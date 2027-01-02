import React, { useEffect, useState } from "react";

import "@radix-ui/themes/styles.css";
import { Theme } from "@radix-ui/themes";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";

import Home from "./src/pages/Home";
import ProductCatalog from "./src/pages/ProductCatalog";
import ProductDetails from "./src/pages/ProductDetails";
import Cart from "./src/pages/Cart";
import Checkout from "./src/pages/Checkout";
import NotFound from "./src/pages/NotFound";
import Account from "./src/pages/AccountPage";
import AboutPage from "./src/pages/AboutPage";
import BookingViewPage from "./src/pages/BookingViewPage";
import LocationLinkPage from "./src/pages/LocationLinkPage";
import Terms from "./src/components/policies/Terms";
import Cancellation from "./src/components/policies/Cancellation";
import Privacy from "./src/components/policies/Privacy";
import Refund from "./src/components/policies/Refund";
import HomeCollection from "./src/components/policies/HomeCollection";

import ScrollToTop from "./src/utils/ScrollToTop";     // ✅ Added
import GoogleAnalyticsTracker from "./src/components/GoogleAnalyticsTracker"
import { CartProvider } from "./src/context/CartContext";
import { ToastProvider } from "./src/context/ToastManager";
import LoginModal from "./src/components/LoginModal";
import { AUTH_EVENTS } from "./src/api/authEvent";

const App: React.FC = () => {
  const [showLogin, setShowLogin] = useState(false);

  useEffect(() => {
    const handleUnauthorized = () => {
      //setShowLogin(prev => prev || true);
      console.log("in")
      setShowLogin(true)
    };

    window.addEventListener(AUTH_EVENTS.UNAUTHORIZED, handleUnauthorized);

    return () => {
      window.removeEventListener(AUTH_EVENTS.UNAUTHORIZED, handleUnauthorized);
    };
  }, []);

  return (
    <Theme appearance="inherit" radius="large" scaling="100%">
      <ToastProvider>
        <CartProvider>
          <Router>
            <GoogleAnalyticsTracker />
            <ScrollToTop />  {/* ✅ Scroll to top on route change */}

            <main className="min-h-screen">
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/products" element={<ProductCatalog />} />
                <Route
                  path="/product-details/:product_type/:id"
                  element={<ProductDetails />}
                />
                <Route path="/cart" element={<Cart />} />
                <Route path="/checkout" element={<Checkout />} />
                <Route path="/account" element={<Account />} />

                <Route path="/booking/:id" element={<BookingViewPage />} />
                <Route path="/about" element={<AboutPage />} />
                {/* Customer's "confirm your address" link (public, no login) */}
                <Route path="/location/:token" element={<LocationLinkPage />} />
                {/* The same page after it moved the token out of the address bar */}
                <Route path="/location" element={<LocationLinkPage />} />

                {/* Policies */}
                <Route path="/policy/terms" element={<Terms />} />
                <Route path="/policy/cancellation" element={<Cancellation />} />
                <Route path="/policy/privacy" element={<Privacy />} />
                <Route path="/policy/refund" element={<Refund />} />
                <Route path="/policy/homecollection" element={<HomeCollection />} />

                <Route path="*" element={<NotFound />} />

              </Routes>
            </main>
            {/* 🔐 Global Login Popup */}
            <LoginModal
              isOpen={showLogin}
              onClose={() => setShowLogin(false)}
              onLoginSuccess={(user) => {
                console.log("Logged in:", user);
                window.location.reload()
              }}
            />
          </Router>
        </CartProvider>
      </ToastProvider>
    </Theme>
  );
};

export default App;
