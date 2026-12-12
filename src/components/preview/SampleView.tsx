"use client";
import dynamic from "next/dynamic";

export const SampleView = dynamic(() => import("./SampleWorkspace"), {
  ssr: false,
  loading: () => <p role="status">Loading sample data…</p>,
});
