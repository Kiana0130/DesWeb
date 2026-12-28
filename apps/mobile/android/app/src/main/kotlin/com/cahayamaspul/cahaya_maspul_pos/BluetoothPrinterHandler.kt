package com.cahayamaspul.cahaya_maspul_pos

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Native Android Classic Bluetooth SPP (RFCOMM) driver untuk printer thermal AccessGO.
 * Tidak pernah mengembalikan sukses palsu apabila adapter mati, izin ditolak, atau socket gagal.
 */
class BluetoothPrinterHandler(private val activity: Activity) : MethodChannel.MethodCallHandler {
    companion object {
        const val CHANNEL_NAME = "com.cahayamaspul.pos/printer_bluetooth"
        const val REQUEST_CODE_BT_PERMISSIONS = 4501
        private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeSocket: BluetoothSocket? = null
    private var pendingPermissionResult: MethodChannel.Result? = null

    private fun bluetoothAdapter(): BluetoothAdapter? {
        val manager = activity.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return manager?.adapter
    }

    private fun requiredPermissions(): Array<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_SCAN,
            )
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }
    }

    private fun hasAllPermissions(): Boolean {
        return requiredPermissions().all { perm ->
            activity.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED
        }
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "requestPermissions" -> handleRequestPermissions(result)
            "listDevices" -> handleListDevices(result)
            "connect" -> {
                val address = call.argument<String>("address")?.trim().orEmpty()
                handleConnect(address, result)
            }
            "write" -> {
                val bytes = call.argument<ByteArray>("bytes")
                if (bytes == null) {
                    result.error("INVALID_PRINTER_CONFIG", "Payload cetak kosong.", null)
                } else {
                    handleWrite(bytes, result)
                }
            }
            "isConnected" -> {
                result.success(activeSocket?.isConnected == true)
            }
            "disconnect" -> {
                closeSocket()
                result.success(null)
            }
            else -> result.notImplemented()
        }
    }

    private fun handleRequestPermissions(result: MethodChannel.Result) {
        if (hasAllPermissions()) {
            result.success(true)
            return
        }
        pendingPermissionResult?.success(false)
        pendingPermissionResult = result
        activity.requestPermissions(requiredPermissions(), REQUEST_CODE_BT_PERMISSIONS)
    }

    fun onRequestPermissionsResult(requestCode: Int, grantResults: IntArray): Boolean {
        if (requestCode != REQUEST_CODE_BT_PERMISSIONS) return false
        val pending = pendingPermissionResult
        pendingPermissionResult = null
        val granted = grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }
        pending?.success(granted)
        return true
    }

    @SuppressLint("MissingPermission")
    private fun handleListDevices(result: MethodChannel.Result) {
        if (!hasAllPermissions()) {
            result.error("BLUETOOTH_PERMISSION_DENIED", "Izin Bluetooth belum diberikan.", null)
            return
        }
        val adapter = bluetoothAdapter()
        if (adapter == null) {
            result.error("PRINTER_NOT_FOUND", "Perangkat Android tidak memiliki adaptor Bluetooth.", null)
            return
        }
        if (!adapter.isEnabled) {
            result.error("BLUETOOTH_DISABLED", "Bluetooth belum diaktifkan.", null)
            return
        }

        val devices = adapter.bondedDevices.orEmpty().map { dev ->
            val rawName = dev.name?.trim().orEmpty()
            val lower = rawName.lowercase()
            val hint = when {
                lower.contains("accessgo") -> "AccessGO"
                lower.contains("rpp") || lower.contains("mpt") || lower.contains("pos") -> "Thermal BT"
                else -> null
            }
            mapOf(
                "address" to dev.address,
                "displayName" to if (rawName.isNotEmpty()) rawName else dev.address,
                "isPaired" to true,
                "vendorHint" to hint,
            )
        }
        result.success(devices)
    }

    @SuppressLint("MissingPermission")
    private fun handleConnect(address: String, result: MethodChannel.Result) {
        if (!hasAllPermissions()) {
            result.error("BLUETOOTH_PERMISSION_DENIED", "Izin Bluetooth belum diberikan.", null)
            return
        }
        if (address.isEmpty()) {
            result.error("INVALID_PRINTER_CONFIG", "Alamat MAC Bluetooth kosong.", null)
            return
        }
        val adapter = bluetoothAdapter()
        if (adapter == null) {
            result.error("PRINTER_NOT_FOUND", "Adaptor Bluetooth tidak tersedia.", null)
            return
        }
        if (!adapter.isEnabled) {
            result.error("BLUETOOTH_DISABLED", "Bluetooth belum aktif.", null)
            return
        }

        executor.execute {
            closeSocket()
            try {
                if (adapter.isDiscovering) {
                    adapter.cancelDiscovery()
                }
                val device = adapter.getRemoteDevice(address)
                val socket = device.createRfcommSocketToServiceRecord(SPP_UUID)
                socket.connect()
                activeSocket = socket
                mainHandler.post { result.success(null) }
            } catch (e: IllegalArgumentException) {
                mainHandler.post {
                    result.error("INVALID_PRINTER_CONFIG", "Format alamat MAC Bluetooth tidak valid: $address", null)
                }
            } catch (e: IOException) {
                closeSocket()
                mainHandler.post {
                    result.error("PRINTER_OFF", "Gagal terhubung ke printer Bluetooth: ${e.message}", null)
                }
            }
        }
    }

    private fun handleWrite(bytes: ByteArray, result: MethodChannel.Result) {
        val socket = activeSocket
        if (socket == null || !socket.isConnected) {
            result.error("BLUETOOTH_DISCONNECTED", "Koneksi Bluetooth tidak aktif.", null)
            return
        }
        executor.execute {
            try {
                val out = socket.outputStream
                out.write(bytes)
                out.flush()
                mainHandler.post { result.success(bytes.size) }
            } catch (e: IOException) {
                closeSocket()
                mainHandler.post {
                    result.error("BLUETOOTH_DISCONNECTED", "Koneksi Bluetooth terputus saat mencetak: ${e.message}", null)
                }
            }
        }
    }

    private fun closeSocket() {
        try {
            activeSocket?.close()
        } catch (_: IOException) {
            // Abaikan error close
        } finally {
            activeSocket = null
        }
    }

    fun dispose() {
        closeSocket()
        executor.shutdownNow()
    }
}
