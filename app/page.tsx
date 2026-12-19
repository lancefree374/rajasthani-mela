"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { QrCode, Search, BarChart3, ScanLine, Keyboard, IdCard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import QrScanner from "@/components/qr-scanner";
import DaySelector from "@/components/day-selector";
import ScanResult, {
  type ScanResultData,
  type ScanStatus,
} from "@/components/scan-result";
import StatsPanel from "@/components/stats-panel";
import BadgeDashboard from "@/components/badge-dashboard";

interface StatsData {
  totalGuests: number;
  checkedInCount: number;
  perDay: { day: number; count: number }[];
  recentCheckins: {
    name: string;
    regNum: string;
    mobile_number: string;
    day: number;
    checkin_time: string;
  }[];
}

const DAYS = [1, 2, 3, 4, 5, 6, 7, 8];
const EVENT_DATES = ["2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];

function normalizeTicketId(scannedText: string) {
  let regNum = scannedText.trim();
  if (regNum.includes("?")) {
    try {
      const url = new URL(regNum);
      const param = url.searchParams.get("regNum") || url.searchParams.get("reg") || url.searchParams.get("id");
      if (param) regNum = param;
    } catch {
      // Not a URL; use the scanned text as-is.
    }
  }
  return regNum.toUpperCase();
}

export default function Home() {
  const [selectedDay, setSelectedDay] = useState(1);
  const [scanLocation, setScanLocation] = useState<"gate" | "dinner">("gate");
  const [scannerMode, setScannerMode] = useState("scan");
  const [scanResult, setScanResult] = useState<ScanResultData>({
    status: "idle",
  });
  const [isCheckingIn, setIsCheckingIn] = useState(false);
  const [usbScanResult, setUsbScanResult] = useState<ScanResultData>({
    status: "idle",
  });
  const [usbCheckingIn, setUsbCheckingIn] = useState(false);
  const usbInputRef = useRef<HTMLInputElement>(null);
  const usbQueueRef = useRef<string[]>([]);
  const usbProcessingRef = useRef(false);
  const usbPendingIdsRef = useRef(new Set<string>());
  const lastUsbScanRef = useRef<{ regNum: string; time: number }>({
    regNum: "",
    time: 0,
  });
  const [manualRegNum, setManualRegNum] = useState("");
  const [manualResult, setManualResult] = useState<ScanResultData>({
    status: "idle",
  });
  const [manualCheckingIn, setManualCheckingIn] = useState(false);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [dayCounts, setDayCounts] = useState<Record<number, number>>({});

  const fetchStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const res = await fetch(`/api/stats?day=${selectedDay}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setStats(data);
      const counts: Record<number, number> = {};
      data.perDay?.forEach((d: { day: number; count: number }) => {
        counts[d.day] = d.count;
      });
      setDayCounts(counts);
    } catch (err: any) {
      setStats(null);
    } finally {
      setStatsLoading(false);
    }
  }, [selectedDay]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  const recordSuccessfulCheckIn = useCallback((result: ScanResultData) => {
    if (result.status !== "checked_in") return;
    setStats((current) => current ? {
      ...current,
      checkedInCount: current.checkedInCount + 1,
      perDay: current.perDay.some((item) => item.day === selectedDay)
        ? current.perDay.map((item) => item.day === selectedDay ? { ...item, count: item.count + 1 } : item)
        : [...current.perDay, { day: selectedDay, count: 1 }].sort((a, b) => a.day - b.day),
      recentCheckins: result.guest
        ? [{ ...result.guest, day: selectedDay, checkin_time: result.checkin?.time ?? new Date().toISOString() }, ...current.recentCheckins].slice(0, 50)
        : current.recentCheckins,
    } : current);
    setDayCounts((current) => ({ ...current, [selectedDay]: (current[selectedDay] ?? 0) + 1 }));
  }, [selectedDay]);

  const processCheckIn = useCallback(
    async (regNum: string): Promise<ScanResultData> => {
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ regNum, day: selectedDay, eventDate: EVENT_DATES[selectedDay - 1], location: scanLocation }),
        });
        const data = await res.json();

        if (data.error || !res.ok) {
          return {
            status: (data.status === "invalid" ? "not_found" : "error") as ScanStatus,
            message: data.message || data.error || "The scan could not be processed.",
          };
        }

        return {
          status: (data.status === "invalid" ? "not_found" : data.status) as ScanStatus,
          message: data.message || data.error,
          guest: data.guest,
          checkin: data.checkin,
        };
      } catch (err: any) {
        return {
          status: "error" as ScanStatus,
          message: err.message || "Network error. Please try again.",
        };
      }
    },
    [scanLocation, selectedDay],
  );

  const handleScan = useCallback(
    async (decodedText: string) => {
      const regNum = normalizeTicketId(decodedText);

      setScanResult({ status: "loading" });
      setIsCheckingIn(true);

      const result = await processCheckIn(regNum);
      setScanResult(result);
      setIsCheckingIn(false);

      recordSuccessfulCheckIn(result);
    },
    [processCheckIn, recordSuccessfulCheckIn],
  );

  const processUsbQueue = useCallback(async () => {
    if (usbProcessingRef.current) return;
    usbProcessingRef.current = true;

    try {
      while (usbQueueRef.current.length > 0) {
        const regNum = usbQueueRef.current.shift()!;
        setUsbScanResult({ status: "loading" });
        setUsbCheckingIn(true);

        try {
          const result = await processCheckIn(regNum);
          setUsbScanResult(result);
          recordSuccessfulCheckIn(result);
        } finally {
          usbPendingIdsRef.current.delete(regNum);
        }
      }
    } finally {
      usbProcessingRef.current = false;
      setUsbCheckingIn(false);
    }
  }, [processCheckIn, recordSuccessfulCheckIn]);

  const handleUsbSubmit = useCallback(
    (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const input = usbInputRef.current;
      const regNum = normalizeTicketId(input?.value ?? "");
      if (input) {
        input.value = "";
        input.focus();
      }
      if (!regNum) return;

      const now = Date.now();
      if (
        usbPendingIdsRef.current.has(regNum) ||
        (regNum === lastUsbScanRef.current.regNum &&
          now - lastUsbScanRef.current.time < 1800)
      ) {
        return;
      }

      lastUsbScanRef.current = { regNum, time: now };
      usbPendingIdsRef.current.add(regNum);
      usbQueueRef.current.push(regNum);
      void processUsbQueue();
    },
    [processUsbQueue],
  );

  useEffect(() => {
    if (scannerMode !== "usb") return;
    usbInputRef.current?.focus();
  }, [scannerMode]);

  const handleManualSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!manualRegNum.trim()) return;

      setManualResult({ status: "loading" });
      setManualCheckingIn(true);

      const result = await processCheckIn(manualRegNum.trim());
      setManualResult(result);
      setManualCheckingIn(false);

      if (result.status === "checked_in") {
        setManualRegNum("");
        recordSuccessfulCheckIn(result);
      }
    },
    [manualRegNum, processCheckIn, recordSuccessfulCheckIn],
  );

  const dismissScanResult = () => setScanResult({ status: "idle" });
  const dismissManualResult = () => setManualResult({ status: "idle" });

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900">
      {/* Header */}
      <header className="border-b border-border bg-card/80 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary">
              <QrCode className="h-6 w-6 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight">
                Rajasthani Mela
              </h1>
              <p className="text-xs text-muted-foreground">
                Entry scanning & badge management
              </p>
            </div>
          </div>
          <Button
            onClick={fetchStats}
            variant="outline"
            size="sm"
            className="gap-2"
          >
            <BarChart3 className="h-4 w-4" />
            Refresh
          </Button>
        </div>
      </header>

      <Tabs defaultValue="scanner" className="mx-auto max-w-6xl px-4 pb-12">
        <TabsList className="mt-4 grid w-full grid-cols-2">
          <TabsTrigger value="scanner" className="gap-2"><ScanLine className="h-4 w-4" />Mela entry</TabsTrigger>
          <TabsTrigger value="badges" className="gap-2"><IdCard className="h-4 w-4" />Rajasthani Mela badges</TabsTrigger>
        </TabsList>
        <TabsContent value="scanner">
        {/* Day Selector */}
        <div className="py-4">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-semibold text-muted-foreground">Select Event Date</p>
              <label className="flex items-center gap-2 text-sm font-medium">Scan location
                <select value={scanLocation} onChange={(event) => setScanLocation(event.target.value as "gate" | "dinner")} className="h-10 rounded-md border border-input bg-background px-3">
                  <option value="gate">Gate</option>
                  <option value="dinner">Dinner Area (Choki Dhani)</option>
                </select>
              </label>
            </div>
            <DaySelector days={DAYS} selectedDay={selectedDay} onSelect={setSelectedDay} dayCounts={dayCounts} dateLabels={EVENT_DATES.map((date) => new Date(`${date}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }))} />
          </div>
        </div>

        {/* Main Content */}
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Left: Scanner / Manual Entry */}
          <div className="space-y-4">
            <Tabs value={scannerMode} onValueChange={setScannerMode} className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="scan" className="gap-2">
                  <ScanLine className="h-4 w-4" />
                  Camera Scan
                </TabsTrigger>
                <TabsTrigger value="usb" className="gap-2">
                  <Keyboard className="h-4 w-4" />
                  USB Scanner
                </TabsTrigger>
                <TabsTrigger value="manual" className="gap-2">
                  <Keyboard className="h-4 w-4" />
                  Manual Entry
                </TabsTrigger>
              </TabsList>

              {/* Camera Scan Tab */}
              <TabsContent value="scan" className="space-y-4">
                <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
                  <div className="mb-4 text-center">
                    <h2 className="text-base font-semibold">
                      Scan QR Code · {EVENT_DATES[selectedDay - 1]} · {scanLocation === "gate" ? "Gate" : "Dinner Area"}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Point the camera at an event QR code. Duplicate scans are blocked atomically.
                    </p>
                  </div>
                  <QrScanner onScan={handleScan} />
                </div>

                {scanResult.status !== "idle" && (
                  <ScanResult
                    result={scanResult}
                    onConfirm={dismissScanResult}
                    onDismiss={dismissScanResult}
                    isCheckingIn={isCheckingIn}
                  />
                )}
              </TabsContent>

              <TabsContent value="usb" className="space-y-4">
                <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
                  <div className="mb-4 text-center">
                    <h2 className="text-base font-semibold">
                      USB Scanner · {EVENT_DATES[selectedDay - 1]} · {scanLocation === "gate" ? "Gate" : "Dinner Area"}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Connect a USB QR scanner, then scan a ticket. The scanner types the ID and submits it on Enter.
                    </p>
                  </div>
                  <form onSubmit={handleUsbSubmit} className="space-y-3">
                    <Input
                      ref={usbInputRef}
                      type="text"
                      aria-label="USB scanner ticket ID"
                      placeholder="Waiting for USB scanner..."
                      className="text-center uppercase"
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                    />
                    <p className="text-center text-xs text-muted-foreground">
                      The field clears and refocuses automatically after each scan.
                    </p>
                  </form>
                </div>

                {usbScanResult.status !== "idle" && (
                  <ScanResult
                    result={usbScanResult}
                    onConfirm={() => setUsbScanResult({ status: "idle" })}
                    onDismiss={() => setUsbScanResult({ status: "idle" })}
                    isCheckingIn={usbCheckingIn}
                  />
                )}
              </TabsContent>

              {/* Manual Entry Tab */}
              <TabsContent value="manual" className="space-y-4">
                <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
                  <div className="mb-4 text-center">
                    <h2 className="text-base font-semibold">
                      Manual Check-in · {EVENT_DATES[selectedDay - 1]} · {scanLocation === "gate" ? "Gate" : "Dinner Area"}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Enter the registration number printed on the flyer
                    </p>
                  </div>
                  <form onSubmit={handleManualSubmit} className="space-y-4">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          type="text"
                          placeholder="e.g. BI2Q4U"
                          value={manualRegNum}
                          onChange={(e) => setManualRegNum(e.target.value)}
                          className="pl-10 uppercase"
                          autoComplete="off"
                          disabled={manualCheckingIn}
                        />
                      </div>
                      <Button
                        type="submit"
                        disabled={manualCheckingIn || !manualRegNum.trim()}
                      >
                        Check In
                      </Button>
                    </div>
                  </form>
                </div>

                {manualResult.status !== "idle" && (
                  <ScanResult
                    result={manualResult}
                    onConfirm={dismissManualResult}
                    onDismiss={dismissManualResult}
                    isCheckingIn={manualCheckingIn}
                  />
                )}
              </TabsContent>
            </Tabs>
          </div>

          {/* Right: Stats Panel */}
          <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-muted-foreground" />
              <h2 className="text-base font-semibold">
                Statistics — Day {selectedDay}
              </h2>
            </div>
            <StatsPanel
              stats={stats}
              loading={statsLoading}
              selectedDay={selectedDay}
            />
          </div>
        </div>
        </TabsContent>
        <TabsContent value="badges" className="pt-5"><BadgeDashboard /></TabsContent>
      </Tabs>
    </div>
  );
}
