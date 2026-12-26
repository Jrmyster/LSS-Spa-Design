import { BOOKING_URL, PHONE_URL, PHONE_DISPLAY, HAS_PROMOTIONS } from "@/lib/content";
import { useState, useEffect, useRef } from "react";
import { Menu, X, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";

const NAV_LINKS = [
  { name: "Home", href: "#home" },
  { name: "Promotions", href: "#promotions" },
  { name: "Services", href: "#services" },
  { name: "Multi-Polar RF", href: "#rf-treatments" },
  { name: "About Kim", href: "#about" },
  { name: "Inside the Studio", href: "#inside-the-studio" },
  { name: "Gallery", href: "#transformation-gallery" },
  { name: "Community", href: "#community-events" },
  { name: "Contact", href: "#contact" },
].filter((link) => link.href !== "#promotions" || HAS_PROMOTIONS);

export function Navbar() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // The section is rendered by React after a new page's initial anchor lookup.
    const sectionId = window.location.hash.slice(1);
    if (sectionId) {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: "instant", block: "start" });
    }
  }, []);

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 20);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1280px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setIsMobileMenuOpen(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  return (
    <header
      onKeyDown={(event) => {
        if (event.key === "Escape" && isMobileMenuOpen) {
          setIsMobileMenuOpen(false);
          menuButtonRef.current?.focus();
        }
      }}
      className={`sticky top-0 z-50 py-3 transition-colors duration-300 ${
        isScrolled
          ? "bg-white/95 backdrop-blur-md shadow-sm border-b border-border/50"
          : "bg-background border-b border-transparent"
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-3 sm:flex sm:justify-between sm:gap-4">

          {/* Logo */}
          <a href={`${import.meta.env.BASE_URL}#home`} className="flex min-w-0 items-center gap-2 group sm:shrink-0">
            <div className="w-10 h-10 shrink-0 rounded-full bg-primary flex items-center justify-center shadow-lg shadow-primary/20 group-hover:scale-105 transition-transform duration-300">
              <span className="font-display font-bold text-primary-foreground text-xl">LSS</span>
            </div>
            <div className="flex flex-col">
              <span className="font-display font-bold text-base sm:text-lg leading-none text-foreground tracking-wide">
                SPA & WELLNESS
              </span>
              <span className="text-[10px] uppercase tracking-widest text-muted-foreground font-semibold">
                By Kim Collins
              </span>
            </div>
          </a>

          {/* A separate action row keeps both buttons visible on narrow phones. */}
          <div className="col-span-2 row-start-2 flex items-center gap-3 sm:ml-auto sm:shrink-0">

            <a
              href={PHONE_URL}
              className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full border border-border px-4 text-sm font-semibold text-foreground hover:text-secondary transition-colors sm:flex-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              aria-label={`Call us at ${PHONE_DISPLAY}`}
            >
              <Phone className="w-4 h-4 text-secondary shrink-0" />
              <span className="sm:hidden">Call</span>
              <span className="hidden sm:inline whitespace-nowrap">
                {PHONE_DISPLAY}
              </span>
            </a>

            {/* Book Now — always visible */}
            <Button
              asChild
              size="sm"
              className="flex-1 sm:flex-none rounded-full px-5 sm:px-6 min-h-[44px] shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 transition-all text-sm whitespace-nowrap"
            >
              <a href={BOOKING_URL} target="_blank" rel="noopener noreferrer">
                Book Now
              </a>
            </Button>

          </div>
          <button
            ref={menuButtonRef}
            type="button"
            className="col-start-2 row-start-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-muted xl:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label="Toggle menu"
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-navigation"
          >
            {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>

        <nav aria-label="Main navigation" className="hidden xl:flex items-center justify-center gap-6 pt-3 mt-3 border-t border-border/50">
          {NAV_LINKS.map((link) => (
            <a
              key={link.name}
              href={`${import.meta.env.BASE_URL}${link.href}`}
              className="text-sm font-medium whitespace-nowrap text-foreground/80 hover:text-secondary transition-colors relative group"
            >
              {link.name}
              <span className="absolute -bottom-1 left-0 w-0 h-0.5 bg-secondary transition-all duration-300 group-hover:w-full" />
            </a>
          ))}
        </nav>
      </div>

      {/* Mobile Menu */}
      {isMobileMenuOpen && (
          <div className="xl:hidden mt-3 border-t border-border bg-white">
            <nav id="mobile-navigation" aria-label="Mobile navigation" className="max-h-[50dvh] overflow-y-auto overscroll-contain px-4 py-2 flex flex-col">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.name}
                  href={`${import.meta.env.BASE_URL}${link.href}`}
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="flex min-h-11 shrink-0 items-center text-base font-medium text-foreground py-2.5 border-b border-border/50 last:border-0"
                >
                  {link.name}
                </a>
              ))}

            </nav>
          </div>
      )}
    </header>
  );
}
