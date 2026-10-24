import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { 
  Key, 
  Layers, 
  LogOut, 
  User, 
  ChevronDown, 
  Activity,
  CheckCircle2
} from 'lucide-react';
import { fetchRedisHealth } from '../../api/health';
import { ServiceHealth } from '../../types/health';

interface HeaderProps {
  currentView: 'landing' | 'policies' | 'keys' | 'docs';
  onNavigate: (view: 'landing' | 'policies' | 'keys' | 'docs') => void;
  onOpenAuth: (initialTab?: 'login' | 'register') => void;
}

export const Header: React.FC<HeaderProps> = ({ currentView, onNavigate, onOpenAuth }) => {
  const { user, isAuthenticated, logout } = useAuth();
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [redisHealth, setRedisHealth] = useState<ServiceHealth | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Poll service health every 8 seconds
  useEffect(() => {
    let isMounted = true;

    const checkHealth = async () => {
      const health = await fetchRedisHealth();
      if (isMounted) {
        setRedisHealth(health);
      }
    };

    checkHealth();
    const interval = setInterval(checkHealth, 8000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setProfileDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="sticky top-0 z-50 w-full bg-[#060505]/90 backdrop-blur-md border-b border-white/[0.1]">
      {/* Animated scan beam along the bottom edge */}
      <div aria-hidden className="absolute inset-x-0 -bottom-px h-px scan-beam" />
      <div className="max-w-site mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        {/* Left: Brand Identity */}
        <div 
          onClick={() => onNavigate('landing')} 
          className="flex items-center gap-3 cursor-pointer group select-none"
        >
          <img
            src="/brand/limitzz-logo-64.png"
            alt="Limitzz logo"
            width={36}
            height={36}
            className="w-9 h-9 rounded-full shadow-[0_0_14px_-2px_rgba(239,35,60,0.7)] group-hover:scale-105 transition-transform"
          />
          <div className="flex flex-col">
            <div className="flex items-center gap-1.5">
              <span className="font-[family-name:var(--font-display)] font-bold text-lg tracking-wider uppercase text-[#f2efe9]">
                Limit<span className="text-[#ef233c]">zz</span>
              </span>
            </div>
            <span className="hidden sm:block text-[10px] font-mono text-[#77716c] leading-none tracking-[0.15em] uppercase">
              API protection
            </span>
          </div>
        </div>

        {/* Center: service status */}
        <div className="hidden md:flex items-center gap-3">
          <div 
            title={redisHealth?.healthy ? 'All systems operational' : 'Service is degraded. Checks follow each policy’s outage setting.'}
            className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em]">
            <span className="relative flex h-2 w-2">
              <span className={`relative inline-flex h-2 w-2 ${redisHealth?.healthy ? 'bg-[#4edea3]' : 'bg-[#f43f5e] flicker'}`}></span>
            </span>
            <span className="text-[#77716c]">Status</span>
            <span className={`font-medium ${redisHealth?.healthy ? 'text-[#4edea3]' : 'text-[#f43f5e]'}`}>
              {redisHealth === null ? 'Checking…' : redisHealth.healthy ? 'Operational' : 'Degraded'}
            </span>

          </div>
        </div>

        {/* Right: Auth Action or User Profile */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('docs')}
            className={`px-2 sm:px-3 py-1.5 text-sm font-medium transition-colors ${
              currentView === 'docs' ? 'text-[#f2efe9] shadow-[inset_0_-2px_0_0_#ef233c]' : 'text-[#8f8a85] hover:text-[#f2efe9]'
            }`}
          >
            Docs
          </button>
          {!isAuthenticated ? (
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => onOpenAuth('login')}
                className="whitespace-nowrap px-3 sm:px-3.5 py-1.5 text-sm font-medium text-[#f2efe9] hover:text-[#ff5a36] hover:bg-[#1b1516] transition-colors"
              >
                Sign In
              </button>
              <button
                onClick={() => onOpenAuth('register')}
                className="whitespace-nowrap px-3 sm:px-4 py-1.5 text-sm font-semibold bg-[#ef233c] hover:bg-[#ff3b52] press active:bg-[#b5121b] text-[#060505] transition-all transform hover:-translate-y-0.5"
              >
                Get Started
              </button>
            </div>
          ) : (
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
                className="flex items-center gap-2.5 pl-3 pr-2 py-1.5 bg-[#141011] hover:bg-[#261c1e] border border-white/[0.08] transition-all group"
              >
                <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-[#ef233c] to-[#ff5a36] text-[#060505] font-bold text-xs flex items-center justify-center">
                  {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="flex flex-col text-left">
                  <span className="text-xs font-semibold text-[#f2efe9] leading-tight max-w-[120px] truncate">
                    {user?.name || 'Operator'}
                  </span>
                  <span className="text-[10px] font-mono text-[#ff5a36] leading-tight">
                    SRE Operator
                  </span>
                </div>
                <ChevronDown className="w-4 h-4 text-[#8f8a85] group-hover:text-[#f2efe9] transition-transform duration-200" />
              </button>

              {/* Profile Dropdown Menu */}
              {profileDropdownOpen && (
                <div className="absolute right-0 mt-2 w-64 panel shadow-[6px_6px_0_0_rgba(0,0,0,0.85)] p-2 z-50 text-sm animate-in fade-in slide-in-from-top-2 duration-150">
                  <div className="px-3 py-2 border-b border-white/[0.08] mb-1">
                    <p className="text-xs text-[#8f8a85]">Signed in as</p>
                    <p className="text-sm font-semibold text-[#f2efe9] truncate">{user?.email}</p>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#4edea3]"></span>
                      <span className="text-[10px] font-mono text-[#8f8a85]">Session Active (4h TTL)</span>
                    </div>
                  </div>

                  {/* Policy Studio Under Profile */}
                  <button
                    onClick={() => {
                      onNavigate('policies');
                      setProfileDropdownOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                      currentView === 'policies'
                        ? 'bg-[#ef233c]/15 text-[#ff5a36] font-medium'
                        : 'text-[#e5e1e4] hover:bg-[#261c1e] hover:text-[#f2efe9]'
                    }`}
                  >
                    <Layers className="w-4 h-4 text-[#ef233c]" />
                    <div className="flex flex-col">
                      <span className="font-medium text-xs">Policy Studio & Projects</span>
                      <span className="text-[10px] text-[#8f8a85]">Configure limit rules & fail modes</span>
                    </div>
                  </button>

                  {/* API Keys Under Profile */}
                  <button
                    onClick={() => {
                      onNavigate('keys');
                      setProfileDropdownOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                      currentView === 'keys'
                        ? 'bg-[#ef233c]/15 text-[#ff5a36] font-medium'
                        : 'text-[#e5e1e4] hover:bg-[#261c1e] hover:text-[#f2efe9]'
                    }`}
                  >
                    <Key className="w-4 h-4 text-[#ef233c]" />
                    <div className="flex flex-col">
                      <span className="font-medium text-xs">API Key Studio</span>
                      <span className="text-[10px] text-[#8f8a85]">Generate & revoke Bearer tokens</span>
                    </div>
                  </button>

                  {/* Return to Landing View */}
                  <button
                    onClick={() => {
                      onNavigate('landing');
                      setProfileDropdownOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                      currentView === 'landing'
                        ? 'bg-[#ef233c]/15 text-[#ff5a36] font-medium'
                        : 'text-[#e5e1e4] hover:bg-[#261c1e] hover:text-[#f2efe9]'
                    }`}
                  >
                    <Activity className="w-4 h-4 text-[#4edea3]" />
                    <div className="flex flex-col">
                      <span className="font-medium text-xs">Quick Test Bench</span>
                      <span className="text-[10px] text-[#8f8a85]">Live rate limiter simulator</span>
                    </div>
                  </button>

                  <div className="my-1 border-t border-white/[0.08]" />

                  {/* Logout Button */}
                  <button
                    onClick={async () => {
                      setProfileDropdownOpen(false);
                      await logout();
                      onNavigate('landing');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[#ffb4ab] hover:bg-[#93000a]/20 hover:text-[#ffdad6] transition-colors text-xs font-medium"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
