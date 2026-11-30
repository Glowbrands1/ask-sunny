"use client";

import { useId, useSyncExternalStore } from "react";

import { CheckboxField } from "@/components/ui/controls";

/**
 * "ALSO PUBLISH TO <OTHER APP>": the opt-in box on the AI Training editing
 * screens. Starts unticked; the editor's last choice is remembered in this
 * browser only (a convenience, so storage failing just means it starts
 * unticked). Hidden when publishing to the other app is not set up. The same
 * box, with its own remembered choice, is "Also publish to Leadership Hub".
 */

/*
 * One shared store per box kind ("other app", "Leadership Hub") for every box
 * on the page, read with useSyncExternalStore: the server snapshot is always
 * "unticked", so hydration matches, and the remembered choice shows straight
 * after. When storage is blocked the choice lives in memory for this page only.
 */
function rememberedChoice(storageKey: string) {
  let memory: boolean | null = null;
  const listeners = new Set<() => void>();

  function read(): boolean {
    if (memory !== null) return memory;
    try {
      return window.localStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function remember(value: boolean) {
    try {
      window.localStorage.setItem(storageKey, value ? "1" : "0");
      memory = null;
    } catch {
      memory = value;
    }
    listeners.forEach((listener) => listener());
  }

  return {
    subscribe,
    read,
    remember,
    reset() {
      memory = null;
    },
  };
}

const unticked = () => false;

const toOther = rememberedChoice("ai-training:publish-to-other");
/** The Leadership Hub's box remembers its own choice, apart from the other app's. */
const toHub = rememberedChoice("ai-training:publish-to-hub");

export function usePublishToOther(): [boolean, (value: boolean) => void] {
  return [useSyncExternalStore(toOther.subscribe, toOther.read, unticked), toOther.remember];
}

export function usePublishToHub(): [boolean, (value: boolean) => void] {
  return [useSyncExternalStore(toHub.subscribe, toHub.read, unticked), toHub.remember];
}

/** Test seam: forget the in-memory fallbacks between tests. */
export function resetPublishToOtherForTests() {
  toOther.reset();
  toHub.reset();
}

export function PublishToOtherBox({
  otherAppName,
  checked,
  onChange,
  className,
}: {
  otherAppName: string | null;
  checked: boolean;
  onChange: (value: boolean) => void;
  className?: string;
}) {
  const id = useId();
  if (!otherAppName) return null;
  return <CheckboxField id={`publish-to-other-${id}`} label={`Also publish to ${otherAppName}`} checked={checked} onCheckedChange={onChange} className={className} />;
}

/** A failed save (an error) or a save that worked here but not in the other app or the Hub (a warning, one line per target). */
export function SaveOutcome({ error, warning }: { error: string | null; warning: string | null }) {
  if (error) return <p className="text-sm text-status-failed" role="alert">{error}</p>;
  if (warning) return <p className="text-sm whitespace-pre-line text-status-attention" role="status">{warning}</p>;
  return null;
}
