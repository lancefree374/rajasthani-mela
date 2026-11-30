"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  User,
  Phone,
  Ticket,
  Clock,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export type ScanStatus = "idle" | "loading" | "checked_in" | "already_checked_in" | "not_found" | "configuration_required" | "error";

export interface ScanResultData {
  status: ScanStatus;
  message?: string;
  guest?: {
    name: string;
    mobile_number: string;
    regNum: string;
    category?: string;
    subcategory?: string;
  };
  checkin?: {
    time: string | null;
  } | null;
}

interface ScanResultProps {
  result: ScanResultData;
  onConfirm: () => void;
  onDismiss: () => void;
  isCheckingIn: boolean;
}

export default function ScanResult({
  result,
  onConfirm,
  onDismiss,
  isCheckingIn,
}: ScanResultProps) {
  const [displayTime, setDisplayTime] = useState<string>("");

  useEffect(() => {
    if (result.checkin?.time) {
      try {
        const d = new Date(result.checkin.time);
        setDisplayTime(
          d.toLocaleString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: true,
          }),
        );
      } catch {
        setDisplayTime(String(result.checkin.time));
      }
    } else {
      setDisplayTime("");
    }
  }, [result]);

  const statusConfig: Record<
    ScanStatus,
    { bg: string; border: string; icon: any; title: string }
  > = {
    idle: {
      bg: "bg-muted/30",
      border: "border-border",
      icon: null,
      title: "",
    },
    loading: {
      bg: "bg-muted/30",
      border: "border-border",
      icon: <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />,
      title: "Checking...",
    },
    checked_in: {
      bg: "bg-emerald-50 dark:bg-emerald-950/40",
      border: "border-emerald-500",
      icon: <CheckCircle2 className="h-7 w-7 text-emerald-600" />,
      title: "Entry Granted",
    },
    already_checked_in: {
      bg: "bg-amber-50 dark:bg-amber-950/40",
      border: "border-amber-500",
      icon: <AlertTriangle className="h-7 w-7 text-amber-600" />,
      title: "Already Checked In",
    },
    not_found: {
      bg: "bg-red-50 dark:bg-red-950/40",
      border: "border-red-500",
      icon: <XCircle className="h-7 w-7 text-red-600" />,
      title: "Invalid QR Code",
    },
    configuration_required: {
      bg: "bg-amber-50 dark:bg-amber-950/40",
      border: "border-amber-500",
      icon: <AlertTriangle className="h-7 w-7 text-amber-600" />,
      title: "Ticket Setup Required",
    },
    error: {
      bg: "bg-red-50 dark:bg-red-950/40",
      border: "border-red-500",
      icon: <XCircle className="h-7 w-7 text-red-600" />,
      title: "Error",
    },
  };

  if (result.status === "idle") return null;

  const cfg = statusConfig[result.status];

  return (
    <Card
      className={`overflow-hidden border-2 ${cfg.border} ${cfg.bg} transition-all`}
    >
      <div className="flex items-center gap-3 border-b border-border/50 p-4">
        {cfg.icon}
        <div>
          <h3 className="text-lg font-bold">{cfg.title}</h3>
          {result.message && (
            <p className="text-sm text-muted-foreground">{result.message}</p>
          )}
        </div>
      </div>

      {result.guest && (
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              <User className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Name</p>
              <p className="font-semibold">{result.guest.name}</p>
            </div>
          </div>

          {(result.guest.subcategory || result.guest.category) && <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              <Ticket className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Ticket category</p>
              <p className="font-semibold">{result.guest.subcategory || result.guest.category}</p>
            </div>
          </div>}

          {result.guest.mobile_number && <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              <Phone className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Mobile</p>
              <p className="font-semibold">{result.guest.mobile_number}</p>
            </div>
          </div>}

          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
              <Ticket className="h-5 w-5 text-primary" />
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Reg. Number</p>
              <p className="font-semibold tracking-wider">{result.guest.regNum}</p>
            </div>
          </div>

          {displayTime && (
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <Clock className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground">Check-in Time</p>
                <p className="font-semibold">{displayTime}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {result.status === "checked_in" && (
        <div className="flex gap-3 p-4 pt-0">
          <Button
            onClick={onDismiss}
            className="flex-1"
            variant="default"
            disabled={isCheckingIn}
          >
            Next Guest
          </Button>
        </div>
      )}

      {result.status === "already_checked_in" && (
        <div className="flex gap-3 p-4 pt-0">
          <Button
            onClick={onDismiss}
            className="flex-1"
            variant="outline"
            disabled={isCheckingIn}
          >
            Next Guest
          </Button>
        </div>
      )}

      {(result.status === "not_found" || result.status === "configuration_required") && (
        <div className="flex gap-3 p-4 pt-0">
          <Button
            onClick={onDismiss}
            className="flex-1"
            variant="outline"
            disabled={isCheckingIn}
          >
            Try Again
          </Button>
        </div>
      )}

      {result.status === "error" && (
        <div className="flex gap-3 p-4 pt-0">
          <Button
            onClick={onDismiss}
            className="flex-1"
            variant="outline"
            disabled={isCheckingIn}
          >
            Dismiss
          </Button>
        </div>
      )}
    </Card>
  );
}
