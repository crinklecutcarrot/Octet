package com.music.bitchord.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.compose.runtime.LaunchedEffect
import java.net.DatagramSocket
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.music.bitchord.R
import com.music.bitchord.data.stats.DesktopStatsSync
import com.music.bitchord.ui.components.PAGE_GUTTER
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

internal class LibraryStatsSyncState(private val sync: DesktopStatsSync) {
    var paired by mutableStateOf(sync.paired)
        private set
    var busy by mutableStateOf(false)
        private set
    var status by mutableStateOf<Int?>(null)
        private set

    suspend fun receive(socket: DatagramSocket) = sync.receive(socket) { pull(wake = it) }

    suspend fun pull(code: String? = null, wake: String? = null): Boolean {
        if (busy || !paired && code == null) return false
        busy = true
        status = null
        try {
            val changed = when {
                code != null -> sync.pair(code)
                wake != null -> sync.syncRequested(wake)
                else -> sync.sync()
            }
            paired = sync.paired
            status = when {
                code != null -> R.string.desktop_stats_paired
                changed -> R.string.desktop_stats_synced
                else -> R.string.desktop_stats_current
            }
            return true
        } catch (error: CancellationException) {
            throw error
        } catch (_: DesktopStatsSync.InvalidPairingCode) {
            status = R.string.desktop_stats_invalid_code
        } catch (_: Exception) {
            status = R.string.desktop_stats_unavailable
        } finally {
            busy = false
        }
        return false
    }
}

@Composable
internal fun rememberDevicePairing(): LibraryStatsSyncState {
    val context = LocalContext.current.applicationContext
    val state = remember(context) { LibraryStatsSyncState(DesktopStatsSync(context)) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(state) { state.pull() }
    LifecycleStartEffect(state.paired) {
        val socket = if (state.paired) runCatching { DatagramSocket(42168) }.getOrNull() else null
        val receiver = socket?.let { scope.launch { state.receive(it) } }
        onStopOrDispose {
            socket?.close()
            receiver?.cancel()
        }
    }
    return state
}

@Composable
internal fun DevicePairingControls(state: LibraryStatsSyncState) {
    val scope = rememberCoroutineScope()
    var pairing by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    Column(Modifier.padding(horizontal = PAGE_GUTTER)) {
        SettingsGroup {
            if (state.paired) {
                SettingsRow(
                    title = stringResource(R.string.desktop_stats_sync_now),
                    enabled = !state.busy,
                    onClick = { scope.launch { state.pull() } },
                )
            }
            SettingsRow(
                title = stringResource(if (state.paired) R.string.desktop_stats_pair_again else R.string.desktop_stats_pair),
                enabled = !state.busy,
                onClick = { code = ""; pairing = true },
            )
        }
        val status = if (state.busy) R.string.desktop_stats_syncing else state.status
        if (status != null && !pairing) {
            Text(stringResource(status), style = MaterialTheme.typography.bodySmall)
        }
    }
    if (pairing) {
        AlertDialog(
            onDismissRequest = { if (!state.busy) pairing = false },
            title = { Text(stringResource(R.string.desktop_stats_pair)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(stringResource(R.string.desktop_stats_pair_help))
                    OutlinedTextField(
                        value = code,
                        onValueChange = { code = it },
                        singleLine = true,
                        enabled = !state.busy,
                        label = { Text(stringResource(R.string.desktop_stats_code)) },
                    )
                    (if (state.busy) R.string.desktop_stats_syncing else state.status)?.let {
                        Text(stringResource(it), style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = { scope.launch { if (state.pull(code)) pairing = false } },
                    enabled = code.isNotBlank() && !state.busy,
                ) { Text(stringResource(R.string.desktop_stats_pair_action)) }
            },
            dismissButton = {
                TextButton(onClick = { pairing = false }, enabled = !state.busy) {
                    Text(stringResource(R.string.cancel))
                }
            },
        )
    }
}
