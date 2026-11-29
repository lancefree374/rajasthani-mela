"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { Camera, CameraOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface QrScannerProps {
  onScan: (decodedText: string) => void | Promise<void>;
  disabled?: boolean;
}

export default function QrScanner({ onScan, disabled }: QrScannerProps) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const containerId = "qr-reader-container";
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const lastScanRef = useRef<{ text: string; time: number }>({
    text: "",
    time: 0,
  });
  const onScanRef = useRef(onScan);
  const disabledRef = useRef(disabled);
  const handlingRef = useRef(false);
  onScanRef.current = onScan;
  disabledRef.current = disabled;

  const stopScanner = useCallback(async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        await scannerRef.current.clear();
      } catch {
        // ignore
      }
      scannerRef.current = null;
    }
    setIsScanning(false);
  }, []);

  const startScanner = useCallback(async () => {
    setError(null);
    setStarting(true);
    try {
      const html5Qrcode = new Html5Qrcode(containerId, {
        verbose: false,
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      });
      scannerRef.current = html5Qrcode;

      await html5Qrcode.start(
        { facingMode: "environment" },
        {
          fps: 15,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const size = Math.min(320, Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.78));
            return { width: size, height: size };
          },
          aspectRatio: 1.0,
        },
        (decodedText: string) => {
          const now = Date.now();
          if (
            disabledRef.current ||
            handlingRef.current ||
            decodedText === lastScanRef.current.text &&
            now - lastScanRef.current.time < 1800
          ) {
            return;
          }
          lastScanRef.current = { text: decodedText, time: now };
          handlingRef.current = true;
          Promise.resolve(onScanRef.current(decodedText)).finally(() => {
            window.setTimeout(() => { handlingRef.current = false; }, 200);
          });
        },
        () => {
          // ignore per-frame errors
        },
      );
      setIsScanning(true);
    } catch (err: any) {
      setError(
        err?.message ||
          "Could not access camera. Please allow camera permissions and try again.",
      );
    } finally {
      setStarting(false);
    }
  }, [onScan]);

  useEffect(() => {
    const scanner = scannerRef.current;
    if (!scanner || !isScanning) return;
    try {
      if (disabled) scanner.pause(true);
      else scanner.resume();
    } catch {
      // The decoder can already be in the requested state during a fast scan.
    }
  }, [disabled, isScanning]);

  useEffect(() => {
    return () => {
      if (scannerRef.current) {
        scannerRef.current.stop().then(() => scannerRef.current?.clear()).catch(() => {});
      }
    };
  }, []);

  return (
    <div className="flex flex-col items-center gap-4">
      <div
        id={containerId}
        className={`w-full max-w-sm overflow-hidden rounded-2xl border-2 border-border bg-black transition-opacity ${
          isScanning ? "opacity-100" : "opacity-0 h-0"
        }`}
      />

      {!isScanning && (
        <div className="flex w-full max-w-sm flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-muted/30 p-12 text-center">
          <CameraOff className="mb-3 h-10 w-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            Camera is off. Press the button below to start scanning.
          </p>
        </div>
      )}

      {error && (
        <p className="max-w-sm text-center text-sm text-destructive">{error}</p>
      )}

      <div className="flex gap-3">
        {!isScanning ? (
          <Button
            onClick={startScanner}
            disabled={disabled || starting}
            size="lg"
            className="gap-2"
          >
            {starting ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Camera className="h-5 w-5" />
            )}
            {starting ? "Starting camera..." : "Start Scanning"}
          </Button>
        ) : (
          <Button
            onClick={stopScanner}
            size="lg"
            variant="destructive"
            className="gap-2"
          >
            <CameraOff className="h-5 w-5" />
            Stop Camera
          </Button>
        )}
      </div>
    </div>
  );
}
