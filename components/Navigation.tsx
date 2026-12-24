import React, { useState } from 'react';
import { Globe, Phone, Home, Search, Heart, User, Plane, Plus, Briefcase, UserCheck } from 'lucide-react';
import { getTranslation } from '../services/data';
import { UserMenu } from './auth/UserMenu';

interface TopNavProps {
  navigate: (route: string) => void;
  currentRoute: string;
  isLoggedIn: boolean;
  authUser?: any;
  openEmergency: () => void;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  language: string;
}

export const TopNav: React.FC<TopNavProps> = ({
  navigate,
  currentRoute,
  isLoggedIn,
  authUser,
  openEmergency,
  onOpenAuthModal,
  onLogout,
  language,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const t = (key: string) => getTranslation(language, key);

  const displayName = authUser?.user_metadata?.full_name || authUser?.email?.split('@')[0] || 'My Account';

  return (
    <nav className="hidden md:block bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/70 dark:border-slate-800 shadow-xs sticky top-0 z-40 transition-colors">
      <div className="max-w-7xl mx-auto px-6 lg:px-10 h-[76px] flex items-center justify-between gap-6">
        <div
          className="flex items-center gap-3 cursor-pointer select-none hover:opacity-90 transition-opacity shrink-0"
          onClick={() => navigate('home')}
        >
          <img
            src="https://cdn.phototourl.com/member/2026-09-26-05eff847-7d0c-46b8-b7a0-a986dc4170f0.png"
            alt="GoTrip AI Logo"
            className="h-[46px] w-auto object-contain"
            referrerPolicy="no-referrer"
          />
          <span className="text-xl lg:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
            GoTrip AI
          </span>
        </div>

        <div className="flex items-center gap-1.5 lg:gap-2">
          <button
            onClick={() => navigate('home')}
            className={`px-3.5 py-2 rounded-xl text-sm font-bold capitalize transition-colors ${
              currentRoute === 'home'
                ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t('nav_home')}
          </button>

          <button
            onClick={() => navigate('my-plans')}
            className={`px-3.5 py-2 rounded-xl text-sm font-bold capitalize transition-colors ${
              currentRoute === 'my-plans'
                ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t('nav_my_plans')}
          </button>

          <button
            onClick={() => navigate('itinerary')}
            className={`px-3.5 py-2 rounded-xl text-sm font-bold capitalize transition-colors ${
              currentRoute === 'itinerary'
                ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t('nav_wishlist')}
          </button>

          <div className="w-px h-6 bg-slate-200 dark:bg-slate-700 mx-2 hidden lg:block" />

          <button
            onClick={openEmergency}
            className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-full font-bold flex items-center gap-2 shadow-sm transition-colors text-sm shrink-0"
          >
            <Phone size={15} /> {t('nav_emergency')}
          </button>

          {isLoggedIn ? (
            <div className="relative ml-1">
              <button
                onClick={() => navigate('profile')}
                className={`px-3.5 py-2 rounded-full font-bold transition-colors text-sm flex items-center gap-2 shadow-xs border shrink-0 ${
                  currentRoute === 'profile'
                    ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-slate-800 dark:text-blue-300 dark:border-blue-800'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700 border-slate-200 dark:border-slate-700'
                }`}
              >
                <div className="w-6 h-6 rounded-full bg-blue-600 text-white flex items-center justify-center text-[11px] font-black">
                  {displayName.charAt(0).toUpperCase()}
                </div>
                <span className="max-w-[130px] truncate">{displayName}</span>
              </button>
            </div>
          ) : (
            <button
              onClick={onOpenAuthModal}
              className="ml-1 bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-full font-bold transition-all text-sm shadow-md shadow-blue-500/20 active:scale-95 shrink-0"
            >
              Log In / Sign Up
            </button>
          )}
        </div>
      </div>
    </nav>
  );
};

interface BottomNavProps {
  navigate: (route: string) => void;
  currentRoute: string;
  isLoggedIn: boolean;
  openEmergency: () => void;
  openAddMenu: () => void;
  onOpenAuthModal: () => void;
  language: string;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  navigate,
  currentRoute,
  isLoggedIn,
  openEmergency,
  openAddMenu,
  onOpenAuthModal,
  language,
}) => {
  const t = (key: string) => getTranslation(language, key);

  return (
    <div className="fixed bottom-0 left-0 right-0 bg-white dark:bg-slate-800 border-t border-gray-200 dark:border-slate-700 flex justify-around py-3 pb-safe z-40 md:hidden shadow-lg transition-colors px-2">
      <button
        onClick={() => navigate('home')}
        className={`flex flex-col items-center gap-1 transition-colors ${
          currentRoute === 'home' ? 'text-blue-600' : 'text-gray-400'
        }`}
      >
        <Home size={24} />
        <span className="text-[10px] font-medium capitalize">{t('nav_home')}</span>
      </button>

      <button
        onClick={() => navigate('my-plans')}
        className={`flex flex-col items-center gap-1 transition-colors ${
          currentRoute === 'my-plans' ? 'text-blue-600' : 'text-gray-400'
        }`}
      >
        <Briefcase size={24} />
        <span className="text-[10px] font-medium capitalize">{t('nav_my_plans')}</span>
      </button>

      <button
        onClick={() => navigate('itinerary')}
        className={`flex flex-col items-center gap-1 transition-colors ${
          currentRoute === 'itinerary' ? 'text-blue-600' : 'text-gray-400'
        }`}
      >
        <Heart size={24} />
        <span className="text-[10px] font-medium capitalize">{t('nav_wishlist')}</span>
      </button>

      {/* Add Button */}
      <button
        onClick={openAddMenu}
        className="flex flex-col items-center gap-1 text-gray-400 hover:text-blue-600 transition-colors"
      >
        <div className="bg-blue-600 text-white rounded-full p-1 shadow-md">
          <Plus size={20} />
        </div>
        <span className="text-[10px] font-medium capitalize">{t('nav_add')}</span>
      </button>

      <button onClick={openEmergency} className="flex flex-col items-center gap-1 text-red-500">
        <Phone size={24} />
        <span className="text-[10px] font-medium capitalize">{t('nav_emergency')}</span>
      </button>

      <button
        onClick={() => {
          if (isLoggedIn) {
            navigate('profile');
          } else {
            onOpenAuthModal();
          }
        }}
        className={`flex flex-col items-center gap-1 transition-colors ${
          currentRoute === 'profile' ? 'text-blue-600' : 'text-gray-400'
        }`}
      >
        <User size={24} />
        <span className="text-[10px] font-medium capitalize">
          {isLoggedIn ? t('nav_profile') : 'Log In'}
        </span>
      </button>
    </div>
  );
};
