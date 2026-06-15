"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { SideNav, MobileNav, MoreNavMobile } from "@/components/layout/nav";
import { SearchModal } from "@/components/search-modal";
import { Search } from "lucide-react";
import { AnimatePresence } from "framer-motion";

const PUBLIC_PATHS = ["/login", "/register", "/join"];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPublic = PUBLIC_PATHS.includes(pathname);
  const [searchOpen, setSearchOpen] = useState(false);

  if (isPublic) {
    return (
      <main className="min-h-dvh grid place-items-center p-4">{children}</main>
    );
  }

  return (
    <>
      <SideNav />
      <main className="lg:pl-64 min-h-dvh">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 pb-28 lg:pb-10">
          <div className="flex items-center gap-2 mb-3 lg:hidden">
            <MoreNavMobile />
            <button
              onClick={() => setSearchOpen(true)}
              className="p-2.5 rounded-2xl glass glass-highlight flex-shrink-0 hover:bg-white/40 transition-colors"
            >
              <Search size={16} className="opacity-70" />
            </button>
          </div>
          <div className="hidden lg:block">{children}</div>
          <div className="lg:hidden">{children}</div>
        </div>
      </main>
      <MobileNav />
      <AnimatePresence>
        {searchOpen && <SearchModal onClose={() => setSearchOpen(false)} />}
      </AnimatePresence>
    </>
  );
}
