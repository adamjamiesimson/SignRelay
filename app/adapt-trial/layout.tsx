import type { Metadata } from "next";

export const metadata: Metadata = { title: "Personal signs trial (draft) · SignRelay", robots: { index: false, follow: false } };

export default function AdaptTrialLayout({ children }: Readonly<{ children: React.ReactNode }>) { return children; }
