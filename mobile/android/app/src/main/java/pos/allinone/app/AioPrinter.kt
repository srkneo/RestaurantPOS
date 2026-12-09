package pos.allinone.app

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.webkit.JavascriptInterface
import java.util.UUID

// APP1a2: window.AioPrinter for the POS page. Answers only while the WebView shows the saved POS address.
// listPaired(): printers paired in Android Bluetooth settings as JSON; print(address, base64): "ok" or "error:<message>".
class AioPrinter(
    private val context: Context,
    private val currentUrl: () -> String?,
    private val savedUrl: () -> String?
) {
    private val lock = Any()
    private val idle = Handler(Looper.getMainLooper())
    private var socket: BluetoothSocket? = null
    private var socketAddress: String? = null
    private val closeIdle = Runnable { closeSocket() }

    private fun allowed() = PrintLogic.hostAllowed(currentUrl(), savedUrl())

    private fun adapter(): BluetoothAdapter? =
        (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    private fun canConnect(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    @SuppressLint("MissingPermission")
    @JavascriptInterface
    fun listPaired(): String {
        if (!allowed() || !canConnect()) return "[]"
        val bonded = try { adapter()?.bondedDevices } catch (e: SecurityException) { null } ?: return "[]"
        return PrintLogic.pairedJson(bonded.map { it.name to it.address })
    }

    @SuppressLint("MissingPermission")
    @JavascriptInterface
    fun print(address: String?, base64: String?): String {
        if (!allowed()) return "error:Printing is allowed only on your POS address."
        if (!canConnect()) return "error:Allow Nearby devices (Bluetooth) for AllInOne POS in Android settings."
        val bt = adapter() ?: return "error:This phone has no Bluetooth."
        if (!bt.isEnabled) return "error:Bluetooth is off. Turn it on and try again."
        if (address.isNullOrBlank() || !BluetoothAdapter.checkBluetoothAddress(address)) return "error:Choose a paired printer."
        val data = try { Base64.decode(base64 ?: "", Base64.DEFAULT) } catch (e: IllegalArgumentException) { return "error:The print could not be read." }
        if (data.isEmpty()) return "error:The print could not be read."
        val device = bt.getRemoteDevice(address)
        if (device.type == BluetoothDevice.DEVICE_TYPE_LE) {
            return "error:This printer uses only Bluetooth LE. Use the Android printer app or the print window."
        }
        synchronized(lock) {
            idle.removeCallbacks(closeIdle)
            for (attempt in 1..2) {
                try {
                    val s = openSocket(bt, device)
                    val out = s.outputStream
                    for (part in PrintLogic.chunks(data)) out.write(part)
                    out.flush()
                    idle.postDelayed(closeIdle, PrintLogic.IDLE_MS)
                    return "ok"
                } catch (e: Exception) {
                    closeSocket()
                    if (attempt == 2) return "error:Printer did not answer. Check it is on and paired."
                }
            }
        }
        return "error:Printer did not answer. Check it is on and paired."
    }

    @SuppressLint("MissingPermission")
    private fun openSocket(bt: BluetoothAdapter, device: BluetoothDevice): BluetoothSocket {
        val open = socket
        if (open != null && open.isConnected && socketAddress == device.address) return open
        closeSocket()
        try { bt.cancelDiscovery() } catch (e: SecurityException) { /* not scanning */ }
        val s = device.createRfcommSocketToServiceRecord(UUID.fromString(PrintLogic.SPP_UUID))
        s.connect()
        socket = s
        socketAddress = device.address
        return s
    }

    private fun closeSocket() {
        synchronized(lock) {
            try { socket?.close() } catch (e: Exception) { /* already closed */ }
            socket = null
            socketAddress = null
        }
    }
}
