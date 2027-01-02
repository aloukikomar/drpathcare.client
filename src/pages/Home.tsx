import React from 'react';
import Header from '../components/Header';
import Footer from '../components/Footer';
import HeroSection from '../components/HeroSection';
import FeaturedDiagnostics from '../components/FeaturedDiagnostics';
import TestCategories from '../components/TestCategories';
import WhyChooseUs from '../components/WhyChooseUs';
import PartnersCarousel from '../components/PartnersCarousel';
import GoogleReviews from '../components/GoogleReviews';

const Home: React.FC = () => {
  return (
    <div className="min-h-screen bg-white">
      <Header />
      <main>
        <HeroSection />
        <FeaturedDiagnostics />
        <TestCategories />
        <PartnersCarousel />
        <WhyChooseUs />
        <GoogleReviews />
      </main>
      <Footer />
    </div>
  );
};

export default Home;