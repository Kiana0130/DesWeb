package com.cahayamaspul.cahaya_maspul_pos

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private var bluetoothHandler: BluetoothPrinterHandler? = null
    private var usbHandler: UsbPrinterHandler? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        val bt = BluetoothPrinterHandler(this)
        bluetoothHandler = bt
        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            BluetoothPrinterHandler.CHANNEL_NAME,
        ).setMethodCallHandler(bt)

        val usb = UsbPrinterHandler(this)
        usbHandler = usb
        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            UsbPrinterHandler.CHANNEL_NAME,
        ).setMethodCallHandler(usb)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        val handled = bluetoothHandler?.onRequestPermissionsResult(requestCode, grantResults) == true
        if (!handled) {
            super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        }
    }

    override fun onDestroy() {
        bluetoothHandler?.dispose()
        usbHandler?.dispose()
        super.onDestroy()
    }
}
