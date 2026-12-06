import React, { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import ReactGA from 'react-ga4';

// Pages Import
import HomePage from './pages/HomePage';
import TrackingPage from './pages/TrackingPage';
import TravelLaws from './pages/TravelLaws';
import TrainSchedule from './pages/TrainSchedule'; 
import BlogList from './pages/BlogList';
import BlogDetail from './pages/BlogDetail';
import NewsDetail from './pages/NewsDetail';

import Footer from "./pages/components/Footer";
import BottomNav from "./pages/components/BottomNav";
import AboutUs from './pages/AboutUs';
import Contact from './pages/Contact';
import FAQ from './pages/FAQ';
import Settings from './pages/Settings';
import MetroPage from './pages/MetroPage';
import MetroSchedule from './pages/MetroSchedule';
import MetroFare from './pages/MetroFare';
import MetroMap from './pages/MetroMap';
import MetroRules from './pages/MetroRules';
import PrivacyPolicy from './pages/PrivacyPolicy';
import TermsOfService from './pages/TermsOfService';
import Disclaimer from './pages/Disclaimer';
import NewsList from './pages/NewsList';
import ContentUpload from './pages/ContentUpload';
import LiveTrainsPage from './pages/LiveTrainsPage';
import AdsterraAd from './components/AdsterraAd';

// Capacitor for App (Safe import for Web & Native)
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

// Google Analytics Initialize
const GA_ID = import.meta.env.VITE_GA_MEASUREMENT_ID || "G-LQ6C64TRQH";
if (GA_ID) {
  try {
    ReactGA.initialize(GA_ID);
  } catch (e) {
    console.warn("GA init failed:", e);
  }
}

function AppContent() {
  const navigate = useNavigate();
  const location = useLocation();

  // Google Analytics Page Tracking
  useEffect(() => {
    if (GA_ID) {
      try {
        ReactGA.send({ 
          hitType: 'pageview', 
          page: location.pathname + location.search 
        });
      } catch (e) {
        console.error("GA track error:", e);
      }
    }
  }, [location]);

  // Adsterra Social Bar (runs on all public pages, excluded on admin/settings)
  useEffect(() => {
    const SOCIAL_BAR_SRC = 'https://bauval.org/14/f244f79d0516479f83d424aeede42378';
    const isExcluded = ['/admin-upload', '/settings'].includes(location.pathname);
    const existing = document.querySelector(`script[src="${SOCIAL_BAR_SRC}"]`);

    if (isExcluded) {
      if (existing) existing.remove();
      return;
    }

    if (!existing) {
      const script = document.createElement('script');
      script.src = SOCIAL_BAR_SRC;
      script.async = true;
      script.setAttribute('data-cfasync', 'false');
      document.body.appendChild(script);
    }
  }, [location.pathname]);

  // Capacitor Back Button Handler (Native App Check)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let backHandler;
    try {
      backHandler = CapacitorApp.addListener('backButton', ({ canGoBack }) => {
        if (location.pathname === '/' || !canGoBack) {
          CapacitorApp.exitApp();
        } else {
          navigate(-1);
        }
      });
    } catch (err) {
      console.warn("Capacitor back listener failed:", err);
    }

    return () => {
      if (backHandler && typeof backHandler.then === 'function') {
        backHandler.then(h => h.remove()).catch(() => {});
      }
    };
  }, [location, navigate]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <div style={{ flex: 1 }}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          
          {/* Tracking Routes */}
          <Route path="/track/:trainId" element={<TrackingPage />} />
          <Route path="/tracking/:trainId" element={<TrackingPage />} />
          <Route path="/live-trains" element={<LiveTrainsPage />} />
          
          {/* Schedule Routes */}
          <Route path="/schedule" element={<TrainSchedule />} />
          <Route path="/schedule/:trainSlug" element={<TrainSchedule />} />
          
          <Route path="/travel-laws" element={<TravelLaws />} />
          <Route path="/blogs" element={<BlogList />} />
          <Route path="/blog/:id" element={<BlogDetail />} />
          <Route path="/rail-news" element={<NewsList />} />
          <Route path="/about" element={<AboutUs />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/Contact" element={<Contact />} />
          <Route path="/faq" element={<FAQ />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/admin-upload" element={<ContentUpload />} />
          <Route path="/news/:slug" element={<NewsDetail />} />
          <Route path="/rail-news/:slug" element={<NewsDetail />} />

          {/* পলিসি পেজসমূহ */}
          <Route path="/privacy" element={<PrivacyPolicy />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/terms" element={<TermsOfService />} />
          <Route path="/disclaimer" element={<Disclaimer />} />

          {/* মেট্রো রেল সেকশন */}
          <Route path="/metro-rail" element={<MetroPage />} />  
          <Route path="/metro/schedule" element={<MetroSchedule />} />
          <Route path="/metro/fare" element={<MetroFare />} />
          <Route path="/metro/map" element={<MetroMap />} />
          <Route path="/metro/rules" element={<MetroRules />} />

          {/* ফলব্যাক ক্যাচ-অল রাউট (Google AdSense 404 প্রতিরোধে সেফ রিডাইরেক্ট) */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      
      {/* Global Clean Bottom Native Banner across all pages (except admin/settings/home) */}
      {!['/admin-upload', '/settings', '/'].includes(location.pathname) && (
        <div style={{ padding: '4px 16px 12px', maxWidth: '1200px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
          <AdsterraAd type="native" />
        </div>
      )}

      <Footer /> 
      <BottomNav />
    </div>
  );
}

function App() {
  return (
    <Router>
      <AppContent />
    </Router>
  );
}

export default App;