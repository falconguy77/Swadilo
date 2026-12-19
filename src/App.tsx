import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { AuthModal } from './components/AuthModal';
import { ConsumerHome } from './pages/ConsumerHome';
import { DealDetailPage } from './pages/DealDetailPage';
import { HistoryPage } from './pages/HistoryPage';
import { PartnerPortal } from './pages/PartnerPortal';
import { AdminPanel } from './pages/AdminPanel';
import { BillingCancelPage, BillingSuccessPage } from './pages/BillingResultPage';

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <div className="min-h-screen bg-[#F8F9FA] text-[#111315] flex flex-col">
            <Navbar />
            <div className="flex-1">
              <Routes>
                <Route path="/" element={<ConsumerHome />} />
                <Route path="/deal/:dealId" element={<DealDetailPage />} />
                <Route path="/history" element={<HistoryPage />} />
                <Route path="/partner" element={<PartnerPortal />} />
                <Route path="/admin" element={<AdminPanel />} />
                <Route path="/billing/success" element={<BillingSuccessPage />} />
                <Route path="/billing/cancel" element={<BillingCancelPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
            <footer className="hidden md:block border-t border-gray-200 bg-white py-5">
              <div className="max-w-7xl mx-auto px-6 lg:px-8 flex items-center justify-between text-xs text-[#5B6168]">
                <span>TablePass · Nepal Dining Club</span>
                <span>Kathmandu · Pokhara · Biratnagar · OpenStreetMap &amp; Stripe Billing</span>
              </div>
            </footer>
            <AuthModal />
          </div>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
