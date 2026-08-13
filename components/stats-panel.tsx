"use client";

import { Users, CheckCircle2, TrendingUp, CalendarCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";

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

interface StatsPanelProps {
  stats: StatsData | null;
  loading: boolean;
  selectedDay: number;
}

export default function StatsPanel({ stats, loading, selectedDay }: StatsPanelProps) {
  if (loading && !stats) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-sm text-muted-foreground">Loading statistics...</p>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-sm text-muted-foreground">No statistics available.</p>
      </div>
    );
  }

  const percentage = stats.totalGuests > 0
    ? Math.round((stats.checkedInCount / stats.totalGuests) * 100)
    : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-100 dark:bg-blue-950">
              <Users className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Total Guests</p>
              <p className="text-2xl font-bold">{stats.totalGuests}</p>
            </div>
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Checked In</p>
              <p className="text-2xl font-bold">{stats.checkedInCount}</p>
            </div>
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <div className="mb-2 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-muted-foreground" />
          <p className="text-sm font-medium">Overall Progress</p>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {stats.checkedInCount} / {stats.totalGuests}
          </span>
          <span className="font-bold">{percentage}%</span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${percentage}%` }}
          />
        </div>
      </Card>

      {stats.perDay.length > 0 && (
        <Card className="p-4">
          <div className="mb-3 flex items-center gap-2">
            <CalendarCheck className="h-4 w-4 text-muted-foreground" />
            <p className="text-sm font-medium">Per Day Breakdown</p>
          </div>
          <div className="space-y-2">
            {stats.perDay.map((d) => (
              <div
                key={d.day}
                className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2"
              >
                <span className="text-sm font-medium">Day {d.day}</span>
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-sm font-bold text-primary">
                  {d.count}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {stats.recentCheckins.length > 0 && (
        <Card className="p-4">
          <p className="mb-3 text-sm font-medium">
            Recent Check-ins (Day {selectedDay})
          </p>
          <ScrollArea className="h-[280px] pr-3">
            <div className="space-y-2">
              {stats.recentCheckins.map((c, i) => {
                let timeStr = "";
                try {
                  timeStr = new Date(c.checkin_time).toLocaleTimeString("en-IN", {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: true,
                  });
                } catch {
                  timeStr = "";
                }
                return (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-lg border border-border/50 p-2.5"
                  >
                    <div>
                      <p className="text-sm font-semibold">{c.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.regNum} · {c.mobile_number}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground">{timeStr}</span>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </Card>
      )}
    </div>
  );
}
