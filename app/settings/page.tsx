"use client";

import { useTheme } from "next-themes";
import { Monitor, Settings2, Sun } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

type ThemeChoice = "light" | "dark" | "system";

function ThemeChoiceButton({
  value,
  current,
  onSelect,
  icon: Icon,
  label,
  description,
}: {
  value: ThemeChoice;
  current: string | undefined;
  onSelect: (theme: ThemeChoice) => void;
  icon: LucideIcon;
  label: string;
  description: string;
}) {
  const selected = current === value;

  return (
    <button
      type="button"
      onClick={() => onSelect(value)}
      aria-pressed={selected}
      className={`flex min-w-0 items-start gap-3 rounded-xl border p-4 text-left transition-colors ${
        selected
          ? "border-primary bg-primary/5 ring-1 ring-primary/20"
          : "border-border/60 hover:bg-muted/60"
      }`}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
        <Icon className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        <span className="mt-1 block text-xs leading-5 text-muted-foreground">
          {description}
        </span>
      </span>
    </button>
  );
}

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Appearance</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose how HookRelay looks on this device.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Theme preference</CardTitle>
          <CardDescription>
            Choose a theme or follow your device settings.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <ThemeChoiceButton
            value="light"
            current={theme}
            onSelect={setTheme}
            icon={Sun}
            label="Light"
            description="Use the light dashboard theme."
          />
          <ThemeChoiceButton
            value="dark"
            current={theme}
            onSelect={setTheme}
            icon={Settings2}
            label="Dark"
            description="Use the dark dashboard theme."
          />
          <ThemeChoiceButton
            value="system"
            current={theme}
            onSelect={setTheme}
            icon={Monitor}
            label="System"
            description="Follow your device appearance."
          />
        </CardContent>
      </Card>
    </section>
  );
}
