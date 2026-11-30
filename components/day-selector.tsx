"use client";

import { CalendarDays, Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface DaySelectorProps {
  days: number[];
  selectedDay: number;
  onSelect: (day: number) => void;
  dayCounts: Record<number, number>;
  dateLabels?: string[];
}

export default function DaySelector({
  days,
  selectedDay,
  onSelect,
  dayCounts,
  dateLabels = [],
}: DaySelectorProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {days.map((day) => {
        const isActive = day === selectedDay;
        return (
          <button
            key={day}
            onClick={() => onSelect(day)}
            className={cn(
              "group relative flex items-center gap-2 rounded-xl border-2 px-5 py-3 text-sm font-semibold transition-all",
              isActive
                ? "border-primary bg-primary text-primary-foreground shadow-md"
                : "border-border bg-card text-foreground hover:border-primary/50 hover:bg-muted",
            )}
          >
            <CalendarDays className="h-4 w-4" />
            <span>Day {day}{dateLabels[day - 1] ? <span className="ml-1 opacity-80">· {dateLabels[day - 1]}</span> : null}</span>
            {dayCounts[day] !== undefined && (
              <span
                className={cn(
                  "ml-1 rounded-full px-2 py-0.5 text-xs font-bold",
                  isActive
                    ? "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {dayCounts[day]}
              </span>
            )}
            {isActive && <Check className="h-3.5 w-3.5" />}
          </button>
        );
      })}
    </div>
  );
}
