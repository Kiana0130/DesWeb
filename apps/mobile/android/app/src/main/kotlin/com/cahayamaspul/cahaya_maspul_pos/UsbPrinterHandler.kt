package com.cahayamaspul.cahaya_maspul_pos

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.Executors

/**
 * Native Android USB Host / OTG driver untuk printer thermal kabel EPPOS.
 * - Mendeteksi perangkat USB class Printer (7) maupun endpoint Bulk-OUT vendor-specific.
 * - Meminta izin Android USB Host secara eksplisit via UsbManager.requestPermission.
 * - Membaca status port IEEE 1284 (paper-out / online) apabila interface class == 7.
 * - Tidak pernah mengembalikan sukses palsu bila kabel tercabut atau transfer gagal.
 */
class UsbPrinterHandler(private val activity: Activity) : MethodChannel.MethodCallHandler {
    companion object {
        const val CHANNEL_NAME = "com.cahayamaspul.pos/printer_usb"
        private const val ACTION_USB_PERMISSION = "com.cahayamaspul.cahaya_maspul_pos.USB_PERMISSION"
        private const val USB_CLASS_PRINTER = 7
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    private var activeDevice: UsbDevice? = null
    private var activeInterface: UsbInterface? = null
    private var activeConnection: UsbDeviceConnection? = null
    private var activeOutEndpoint: UsbEndpoint? = null

    private var permissionReceiver: BroadcastReceiver? = null
    private var pendingPermissionResult: MethodChannel.Result? = null

    private fun usbManager(): UsbManager? {
        return activity.getSystemService(Context.USB_SERVICE) as? UsbManager
    }

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "listDevices" -> handleListDevices(result)
            "requestPermission" -> {
                val address = call.argument<String>("address")?.trim().orEmpty()
                val vendorId = call.argument<Int>("vendorId")
                val productId = call.argument<Int>("productId")
                handleRequestPermission(address, vendorId, productId, result)
            }
            "connect" -> {
                val address = call.argument<String>("address")?.trim().orEmpty()
                val vendorId = call.argument<Int>("vendorId")
                val productId = call.argument<Int>("productId")
                handleConnect(address, vendorId, productId, result)
            }
            "write" -> {
                val bytes = call.argument<ByteArray>("bytes")
                val timeoutMs = call.argument<Int>("timeoutMs") ?: 10000
                if (bytes == null) {
                    result.error("INVALID_PRINTER_CONFIG", "Payload cetak USB kosong.", null)
                } else {
                    handleWrite(bytes, timeoutMs, result)
                }
            }
            "queryStatus" -> handleQueryStatus(result)
            "isConnected" -> {
                result.success(activeConnection != null && activeOutEndpoint != null)
            }
            "disconnect" -> {
                closeConnection()
                result.success(null)
            }
            else -> result.notImplemented()
        }
    }

    private fun handleListDevices(result: MethodChannel.Result) {
        val manager = usbManager()
        if (manager == null) {
            result.error("PRINTER_NOT_FOUND", "Layanan Android USB Host tidak tersedia.", null)
            return
        }

        val items = mutableListOf<Map<String, Any?>>()
        for (device in manager.deviceList.values) {
            val match = findPrinterInterfaceAndEndpoint(device) ?: continue
            val (usbInterface, _) = match
            val isPrinterClass = usbInterface.interfaceClass == USB_CLASS_PRINTER
            val manufacturer = device.manufacturerName?.trim().orEmpty()
            val product = device.productName?.trim().orEmpty()
            val combined = listOf(manufacturer, product).filter { it.isNotEmpty() }.joinToString(" ")
            val displayName = if (combined.isNotEmpty()) {
                combined
            } else {
                "USB Printer (${device.vendorId}:${device.productId})"
            }
            val lower = displayName.lowercase()
            val hint = when {
                lower.contains("eppos") -> "EPPOS"
                isPrinterClass -> "USB Printer"
                else -> "USB Bulk-OUT"
            }

            items.add(
                mapOf(
                    "address" to buildAddress(device),
                    "displayName" to displayName,
                    "isPaired" to manager.hasPermission(device),
                    "usbVendorId" to device.vendorId,
                    "usbProductId" to device.productId,
                    "usbInterfaceClass" to usbInterface.interfaceClass,
                    "isUsbPrinterClass" to isPrinterClass,
                    "hasUsbPermission" to manager.hasPermission(device),
                    "vendorHint" to hint,
                ),
            )
        }
        result.success(items)
    }

    private fun handleRequestPermission(
        address: String,
        vendorId: Int?,
        productId: Int?,
        result: MethodChannel.Result,
    ) {
        val manager = usbManager()
        if (manager == null) {
            result.error("PRINTER_NOT_FOUND", "Layanan Android USB Host tidak tersedia.", null)
            return
        }
        val device = findDevice(manager, address, vendorId, productId)
        if (device == null) {
            result.error("USB_UNPLUGGED", "Perangkat USB printer tidak terdeteksi pada port OTG.", null)
            return
        }
        if (manager.hasPermission(device)) {
            result.success(true)
            return
        }

        unregisterPermissionReceiver()
        pendingPermissionResult?.success(false)
        pendingPermissionResult = result

        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                if (intent?.action != ACTION_USB_PERMISSION) return
                val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                unregisterPermissionReceiver()
                val pending = pendingPermissionResult
                pendingPermissionResult = null
                pending?.success(granted)
            }
        }
        permissionReceiver = receiver

        val filter = IntentFilter(ACTION_USB_PERMISSION)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            activity.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            activity.registerReceiver(receiver, filter)
        }

        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_MUTABLE
        } else {
            0
        }
        val permIntent = PendingIntent.getBroadcast(
            activity,
            0,
            Intent(ACTION_USB_PERMISSION).setPackage(activity.packageName),
            flags,
        )
        manager.requestPermission(device, permIntent)
    }

    private fun handleConnect(
        address: String,
        vendorId: Int?,
        productId: Int?,
        result: MethodChannel.Result,
    ) {
        val manager = usbManager()
        if (manager == null) {
            result.error("PRINTER_NOT_FOUND", "Android USB Host tidak tersedia.", null)
            return
        }
        val device = findDevice(manager, address, vendorId, productId)
        if (device == null) {
            result.error("USB_UNPLUGGED", "Perangkat USB printer tidak terhubung.", null)
            return
        }
        if (!manager.hasPermission(device)) {
            result.error("USB_PERMISSION_DENIED", "Izin akses USB Host belum diberikan.", null)
            return
        }
        val match = findPrinterInterfaceAndEndpoint(device)
        if (match == null) {
            result.error(
                "UNSUPPORTED_COMMAND",
                "Perangkat USB tidak memiliki endpoint Bulk-OUT printer ESC/POS.",
                null,
            )
            return
        }

        executor.execute {
            closeConnection()
            val (usbInterface, outEndpoint) = match
            val conn = manager.openDevice(device)
            if (conn == null) {
                mainHandler.post {
                    result.error("USB_UNPLUGGED", "Gagal membuka koneksi perangkat USB.", null)
                }
                return@execute
            }
            val claimed = conn.claimInterface(usbInterface, true)
            if (!claimed) {
                conn.close()
                mainHandler.post {
                    result.error("USB_UNPLUGGED", "Gagal mengklaim interface USB printer.", null)
                }
                return@execute
            }

            activeDevice = device
            activeInterface = usbInterface
            activeConnection = conn
            activeOutEndpoint = outEndpoint
            mainHandler.post { result.success(null) }
        }
    }

    private fun handleQueryStatus(result: MethodChannel.Result) {
        val conn = activeConnection
        val iface = activeInterface
        if (conn == null || iface == null) {
            result.success(
                mapOf(
                    "online" to false,
                    "paperOut" to false,
                    "coverOpen" to false,
                    "statusSupported" to false,
                    "detail" to "Koneksi USB tertutup",
                ),
            )
            return
        }

        if (iface.interfaceClass != USB_CLASS_PRINTER) {
            result.success(
                mapOf(
                    "online" to true,
                    "paperOut" to false,
                    "coverOpen" to false,
                    "statusSupported" to false,
                    "detail" to "USB Bulk-OUT terbuka (status hardware tidak didukung interface ini)",
                ),
            )
            return
        }

        executor.execute {
            // IEEE 1284 USB Printer Class GET_PORT_STATUS (bmRequestType=0xA1, bRequest=0x01)
            val statusBuf = ByteArray(1)
            val read = conn.controlTransfer(0xA1, 0x01, 0, iface.id, statusBuf, 1, 2000)
            if (read == 1) {
                val b = statusBuf[0].toInt() and 0xFF
                val paperOut = (b and 0x20) != 0
                val selectedOnline = (b and 0x10) != 0
                val noError = (b and 0x08) != 0
                mainHandler.post {
                    result.success(
                        mapOf(
                            "online" to (selectedOnline && noError),
                            "paperOut" to paperOut,
                            "coverOpen" to (!noError && !paperOut),
                            "statusSupported" to true,
                            "detail" to "IEEE 1284 port status: 0x${b.toString(16)}",
                        ),
                    )
                }
            } else {
                mainHandler.post {
                    result.success(
                        mapOf(
                            "online" to true,
                            "paperOut" to false,
                            "coverOpen" to false,
                            "statusSupported" to false,
                            "detail" to "Printer tidak mengembalikan port status IEEE 1284",
                        ),
                    )
                }
            }
        }
    }

    private fun handleWrite(bytes: ByteArray, timeoutMs: Int, result: MethodChannel.Result) {
        val conn = activeConnection
        val endpoint = activeOutEndpoint
        if (conn == null || endpoint == null) {
            result.error("USB_UNPLUGGED", "Koneksi USB printer tidak aktif.", null)
            return
        }

        executor.execute {
            val written = conn.bulkTransfer(endpoint, bytes, bytes.size, timeoutMs)
            if (written < 0) {
                closeConnection()
                mainHandler.post {
                    result.error("USB_UNPLUGGED", "Transfer bulk USB gagal atau kabel terputus.", null)
                }
            } else {
                mainHandler.post { result.success(written) }
            }
        }
    }

    private fun buildAddress(device: UsbDevice): String {
        return "${device.vendorId}:${device.productId}:${device.deviceName}"
    }

    private fun findDevice(
        manager: UsbManager,
        address: String,
        vendorId: Int?,
        productId: Int?,
    ): UsbDevice? {
        val devices = manager.deviceList.values
        if (address.isNotEmpty()) {
            devices.firstOrNull { buildAddress(it) == address || it.deviceName == address }?.let {
                return it
            }
        }
        if (vendorId != null && productId != null) {
            return devices.firstOrNull { it.vendorId == vendorId && it.productId == productId }
        }
        return null
    }

    private fun findPrinterInterfaceAndEndpoint(device: UsbDevice): Pair<UsbInterface, UsbEndpoint>? {
        var fallback: Pair<UsbInterface, UsbEndpoint>? = null
        for (i in 0 until device.interfaceCount) {
            val iface = device.getInterface(i)
            for (j in 0 until iface.endpointCount) {
                val ep = iface.getEndpoint(j)
                if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK &&
                    ep.direction == UsbConstants.USB_DIR_OUT
                ) {
                    if (iface.interfaceClass == USB_CLASS_PRINTER) {
                        return Pair(iface, ep)
                    }
                    if (fallback == null) {
                        fallback = Pair(iface, ep)
                    }
                }
            }
        }
        return fallback
    }

    private fun unregisterPermissionReceiver() {
        permissionReceiver?.let {
            try {
                activity.unregisterReceiver(it)
            } catch (_: IllegalArgumentException) {
                // Sudah tidak terdaftar
            }
        }
        permissionReceiver = null
    }

    private fun closeConnection() {
        try {
            val iface = activeInterface
            if (iface != null) {
                activeConnection?.releaseInterface(iface)
            }
            activeConnection?.close()
        } catch (_: Exception) {
            // Abaikan error close
        } finally {
            activeDevice = null
            activeInterface = null
            activeConnection = null
            activeOutEndpoint = null
        }
    }

    fun dispose() {
        unregisterPermissionReceiver()
        closeConnection()
        executor.shutdownNow()
    }
}
