import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Home from "@/pages/Home";
import BookingConfirmed from "@/pages/BookingConfirmed";
import CryoskinResults from "@/pages/CryoskinResults";
import ServiceMenu from "@/pages/ServiceMenu";
import NotFound from "@/pages/not-found";
import { BackToTop } from "@/components/BackToTop";
import AdminStats from "@/pages/AdminStats";
import { usePageTracking } from "@/hooks/useAnalytics";
import { PREVIEW_MODE, BACKEND_PREVIEW_MODE } from "@/lib/content";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function Router() {
  usePageTracking();
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/booking-confirmed" component={BookingConfirmed} />
      <Route path="/cryoskin-results" component={CryoskinResults} />
      <Route path="/menu" component={ServiceMenu} />
      <Route path="/admin-stats">
        {PREVIEW_MODE ? <p className="p-8">Visit statistics are available on the live site. This preview does not record visits or display customer information.</p> : <AdminStats />}
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          {PREVIEW_MODE && (
            <div role="status" className="bg-amber-100 px-4 py-3 text-center text-sm text-amber-950">
              Website preview for Kim — coupon submissions are disabled. Booking and contact links open the real services.
            </div>
          )}
          {BACKEND_PREVIEW_MODE && (
            <div role="status" className="bg-amber-100 px-4 py-3 text-center text-sm text-amber-950">
              Private test website — use test details only. Booking and contact links open the real services.
            </div>
          )}
          <Router />
        </WouterRouter>
        <BackToTop />
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
