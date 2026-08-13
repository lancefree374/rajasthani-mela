"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { Camera, CameraOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

interface QrScannerProps {
  onScan: (decodedText: string) => void;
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
      });
      scannerRef.current = html5Qrcode;

      await html5Qrcode.start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: { width: 250, height: 250 },
          aspectRatio: 1.0,
        },
        (decodedText: string) => {
          const now = Date.now();
          if (
            decodedText === lastScanRef.current.text &&
            now - lastScanRef.current.time < 3000
          ) {
            return;
          }
          lastScanRef.current = { text: decodedText, time: now };
          onScan(decodedText);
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
            disabled={disabled}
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
