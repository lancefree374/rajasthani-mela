"use client";

import { useState, useCallback, useEffect } from "react";
import { QrCode, Search, BarChart3, ScanLine, Keyboard } from "lucide-react";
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

const DAYS = [1, 2, 3];

export default function Home() {
  const [selectedDay, setSelectedDay] = useState(1);
  const [scanResult, setScanResult] = useState<ScanResultData>({
    status: "idle",
  });
  const [isCheckingIn, setIsCheckingIn] = useState(false);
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

  const processCheckIn = useCallback(
    async (regNum: string): Promise<ScanResultData> => {
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ regNum, day: selectedDay }),
        });
        const data = await res.json();

        if (data.error) {
          return {
            status: "error" as ScanStatus,
            message: data.error,
          };
        }

        return {
          status: data.status as ScanStatus,
          message: data.message,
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
    [selectedDay],
  );

  const handleScan = useCallback(
    async (decodedText: string) => {
      let regNum = decodedText.trim();
      // If the QR contains a URL, try to extract regNum param
      if (regNum.includes("?")) {
        try {
          const url = new URL(regNum);
          const param = url.searchParams.get("regNum") || url.searchParams.get("reg");
          if (param) regNum = param;
        } catch {
          // not a URL, use as-is
        }
      }
      regNum = regNum.toUpperCase();

      setScanResult({ status: "loading" });
      setIsCheckingIn(true);

      const result = await processCheckIn(regNum);
      setScanResult(result);
      setIsCheckingIn(false);

      // Refresh stats after a successful check-in
      if (result.status === "checked_in") {
        setTimeout(() => fetchStats(), 500);
      }
    },
    [processCheckIn, fetchStats],
  );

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
        setTimeout(() => fetchStats(), 500);
        setManualRegNum("");
      }
    },
    [manualRegNum, processCheckIn, fetchStats],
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
                Meḥfil-e-Yash Entry Scanner
              </h1>
              <p className="text-xs text-muted-foreground">
                Day-wise QR code check-in system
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

      {/* Day Selector */}
      <div className="mx-auto max-w-6xl px-4 py-4">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
          <p className="mb-3 text-sm font-semibold text-muted-foreground">
            Select Entry Day
          </p>
          <DaySelector
            days={DAYS}
            selectedDay={selectedDay}
            onSelect={setSelectedDay}
            dayCounts={dayCounts}
          />
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pb-12">
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Left: Scanner / Manual Entry */}
          <div className="space-y-4">
            <Tabs defaultValue="scan" className="w-full">
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="scan" className="gap-2">
                  <ScanLine className="h-4 w-4" />
                  Camera Scan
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
                      Scan QR Code for Day {selectedDay}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      Point the camera at the flyer QR code to check in a guest
                    </p>
                  </div>
                  <QrScanner onScan={handleScan} disabled={isCheckingIn} />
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

              {/* Manual Entry Tab */}
              <TabsContent value="manual" className="space-y-4">
                <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
                  <div className="mb-4 text-center">
                    <h2 className="text-base font-semibold">
                      Manual Check-in for Day {selectedDay}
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
      </main>
    </div>
  );
}
