package com.music.bitchord.data.stats

import android.content.Context
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.DatagramSocket
import java.net.DatagramPacket
import java.net.InetSocketAddress
import java.net.Socket
import java.security.SecureRandom
import java.security.MessageDigest
import java.util.UUID
import java.time.YearMonth
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Exchanges device-local snapshots. The paired secret authenticates requests and
 * encrypts each payload, with a fresh nonce binding it to its exchange. */
class DesktopStatsSync(context: Context) {
    private val prefs = context.getSharedPreferences("desktop-listening-sync", Context.MODE_PRIVATE)
    val paired: Boolean get() = prefs.contains("pairing")
    private val lock = Mutex()

    suspend fun pair(code: String): Boolean = pull(code.trim())
    suspend fun sync(): Boolean = pull(null)

    suspend fun receive(socket: DatagramSocket, onSync: suspend (String) -> Unit) {
        val seen = mutableMapOf<String, Long>()
        while (!socket.isClosed) {
            val packet = withContext(Dispatchers.IO) {
                val packet = DatagramPacket(ByteArray(160), 160)
                try { socket.receive(packet); packet } catch (_: java.net.SocketException) { null }
            } ?: return
            val code = prefs.getString("pairing", null) ?: continue
            val (host, _, _, secret) = parse(code)
            if (packet.address.hostAddress != host) continue
            val parts = packet.data.decodeToString(0, packet.length).split(':')
            if (parts.size != 3 || !NONCE.matches(parts[0]) || !SHA256.matches(parts[2])) continue
            val time = parts[1].toLongOrNull() ?: continue
            if (time !in (System.currentTimeMillis() - 60_000)..(System.currentTimeMillis() + 60_000)) continue
            val expected = sign(secret.keyBytes(), "wake-v2:" + parts[0] + ':' + parts[1])
            if (!MessageDigest.isEqual(expected, parts[2].keyBytes())) continue
            val now = System.currentTimeMillis()
            seen.entries.removeAll { it.value < now - 60_000 }
            if (seen.putIfAbsent(parts[0], time) == null) onSync(parts[0])
        }
    }

    suspend fun syncRequested(wake: String): Boolean = pull(null, wake)

    private suspend fun pull(newCode: String?, wake: String? = null): Boolean = lock.withLock {
        withContext(Dispatchers.IO) {
            val code = newCode ?: prefs.getString("pairing", null) ?: return@withContext false
            val (host, port, device, secret) = parse(code)
            val held = DesktopListening.peers().firstOrNull { it.deviceId == device }?.months.orEmpty()
            val nonce = SecureRandom().generateSeed(16).hex()
            val key = secret.keyBytes()
            val phone = prefs.getString("device", null) ?: UUID.randomUUID().toString().replace("-", "")
                .also { check(prefs.edit().putString("device", it).commit()) }
            val acknowledged = JSONObject(prefs.getString("acked-$device", "{}")!!)
            val local = org.json.JSONArray()
            ListeningStats.exportAll().forEach { bucket ->
                val bytes = BucketMath.canonicalBytes(bucket)
                val digest = BucketMath.hash(bytes)
                if (acknowledged.optString(bucket.month) != digest) {
                    local.put(JSONObject().put("bucket", JSONObject(bytes.decodeToString())).put("digest", digest))
                }
            }
            val revision = maxOf(System.currentTimeMillis(), prefs.getLong("revision", 0L) + 1)
            check(prefs.edit().putLong("revision", revision).commit())
            val upload = JSONObject().put("device", phone).put("revision", revision).put("changed", local).put("wake", wake)
            val iv = SecureRandom().generateSeed(12)
            val encryption = Cipher.getInstance("AES/GCM/NoPadding")
            encryption.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
            encryption.updateAAD(("upload-v2:" + nonce).toByteArray())
            val encrypted = Base64.encodeToString(iv + encryption.doFinal(upload.toString().toByteArray()), Base64.NO_WRAP)
            val request = JSONObject().put("nonce", nonce).put("months", JSONObject(held)).put("upload", encrypted).toString()
            val signature = sign(key, "request-v1:" + request).hex()
            val message = JSONObject().put("request", request).put("mac", signature).toString()

            val response = Socket().use { socket ->
                socket.connect(InetSocketAddress(host, port.toInt()), 3000)
                socket.soTimeout = 5000
                socket.getOutputStream().write(message.toByteArray())
                socket.shutdownOutput()
                val input = socket.getInputStream()
                val bytes = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val length = input.read(buffer)
                    if (length == -1) break
                    require(bytes.size() + length <= 16 * 1024 * 1024)
                    bytes.write(buffer, 0, length)
                }
                bytes.toByteArray()
            }

            require(response.size >= 28)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, response, 0, 12))
            cipher.updateAAD(("response-v1:" + nonce).toByteArray())
            val result = JSONObject(cipher.doFinal(response, 12, response.size - 12).decodeToString())
            require(result.getString("device") == device)
            val name = result.getString("name")
            val changed = result.getJSONArray("changed")
            val updates = (0 until changed.length()).map { index ->
                val snapshot = changed.getJSONObject(index)
                val bytes = snapshot.getJSONObject("bucket").toString().toByteArray()
                val month = BucketMath.decode(bytes).month
                val digest = snapshot.getString("digest")
                require(YearMonth.parse(month).toString() == month && SHA256.matches(digest))
                Triple(month, bytes, digest)
            }
            val timestamp = System.currentTimeMillis()
            try {
                updates.forEach { (month, bytes, digest) ->
                    DesktopListening.putMonth(device, name, timestamp, month, bytes, digest)
                }
                prefs.edit().apply {
                    if (newCode != null) putString("pairing", code)
                    result.optJSONObject("received")?.let { putString("acked-$device", it.toString()) }
                }.apply()
            } finally {
                if (updates.isNotEmpty()) ListeningStats.peersChanged()
            }
            updates.isNotEmpty() || (local.length() > 0 && result.has("received"))
        }
    }

    private fun parse(code: String): List<String> {
        val match = PAIRING.matchEntire(code) ?: throw InvalidPairingCode()
        val (host, port, _, _) = match.destructured
        val ip = host.split('.').map(String::toInt)
        if (port != "42167" || ip.any { it !in 0..255 } ||
            !(ip[0] == 10 || ip[0] == 192 && ip[1] == 168 || ip[0] == 172 && ip[1] in 16..31)
        ) throw InvalidPairingCode()
        return match.groupValues.drop(1)
    }

    class InvalidPairingCode : IllegalArgumentException()

    private fun String.keyBytes(): ByteArray = chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    private fun sign(key: ByteArray, message: String): ByteArray = Mac.getInstance("HmacSHA256").run {
        init(SecretKeySpec(key, "HmacSHA256"))
        doFinal(message.toByteArray())
    }

    private fun ByteArray.hex(): String = joinToString("") { "%02x".format(it.toInt() and 0xff) }

    companion object {
        private val PAIRING = Regex("""octet1:(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5}):([a-f0-9]{32}):([a-f0-9]{64})""")
        private val NONCE = Regex("[a-f0-9]{32}")
        private val SHA256 = Regex("[a-f0-9]{64}")
    }
}
