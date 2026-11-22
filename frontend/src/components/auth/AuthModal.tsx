import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { loginCustomer, registerCustomer, generatePasswordOtp, resetPassword } from '../../api/auth';
import { getGuestId } from '../../api/gateway';
import { useCountdown, formatCountdown } from '../../hooks/useTimers';
import { 
  X, 
  LogIn, 
  UserPlus, 
  KeyRound, 
  AlertCircle, 
  CheckCircle2, 
  ArrowRight,
  ShieldCheck,
  Timer
} from 'lucide-react';

/**
 * What a 429 from the auth endpoints blocks:
 * - lockout: sign-in only (5 failed attempts lock it for 15 minutes)
 * - otp: requesting reset codes (3 per 15 minutes per account, 10 per hour per network)
 * - network: every auth request from this IP (more than 30 per minute)
 * - signup: sign-up only (too many sign-ups from this device or network; sign-in keeps working)
 */
type ThrottleScope = 'lockout' | 'otp' | 'network' | 'signup';

interface Throttle {
  scope: ThrottleScope;
  until: number;
  detail: string;
}

const THROTTLE_HEADLINE: Record<ThrottleScope, string> = {
  lockout: 'Sign-in temporarily locked for security',
  otp: 'Too many reset codes requested',
  network: 'Too many requests from your network',
  signup: 'Too many sign-ups from this device or network',
};

function classifyThrottle(fallback: ThrottleScope, message: string): ThrottleScope {
  if (/otp/i.test(message)) return 'otp';
  if (/failed login/i.test(message)) return 'lockout';
  if (/authentication requests from this ip/i.test(message)) return 'network';
  if (/sign-ups/i.test(message)) return 'signup';
  return fallback;
}

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'login' | 'register' | 'otp';
  onSuccessRedirect?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialTab = 'login',
  onSuccessRedirect,
}) => {
  const { login } = useAuth();
  const [activeTab, setActiveTab] = useState<'login' | 'register' | 'otp'>(initialTab);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register form state
  const [registerName, setRegisterName] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');

  // OTP form state
  const [otpStep, setOtpStep] = useState<1 | 2>(1);
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpNewPassword, setOtpNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [throttle, setThrottle] = useState<Throttle | null>(null);
  const secondsLeft = useCountdown(throttle?.until ?? null);

  // Clear the lock notice once the countdown runs out
  useEffect(() => {
    if (throttle && secondsLeft === 0) setThrottle(null);
  }, [throttle, secondsLeft]);

  if (!isOpen) return null;

  const isBlocked = (...scopes: ThrottleScope[]) =>
    throttle !== null && secondsLeft > 0 && (throttle.scope === 'network' || scopes.includes(throttle.scope));

  /** Turns a 429 into a countdown; returns false for any other error so the caller shows it normally. */
  const handleThrottle = (err: any, fallback: ThrottleScope): boolean => {
    if (err?.status !== 429) return false;
    const detail = err.message || 'Please wait before trying again.';
    const scope = classifyThrottle(fallback, detail);
    const seconds = err.retryAfterSeconds ?? (scope === 'network' ? 60 : scope === 'signup' ? 60 * 60 : 15 * 60);
    setThrottle({ scope, until: Date.now() + seconds * 1000, detail });
    setErrorMsg(null);
    return true;
  };

  const lockedLabel = `Locked · ${formatCountdown(secondsLeft)}`;

  const handleTabChange = (tab: 'login' | 'register' | 'otp') => {
    setActiveTab(tab);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const resp = await loginCustomer({ email: loginEmail, password: loginPassword });
      login(resp.token, {
        customerId: resp.customerId,
        name: resp.name,
        email: resp.email,
      });
      setThrottle(null);
      setSuccessMsg('Signed in.');
      setTimeout(() => {
        onClose();
        if (onSuccessRedirect) onSuccessRedirect();
      }, 500);
    } catch (err: any) {
      if (handleThrottle(err, 'lockout')) return;
      setErrorMsg(
        err.status === 401
          ? 'Incorrect email or password. 5 failed attempts lock sign-in for 15 minutes.'
          : err.message || 'Authentication failed. Please verify your credentials.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      await registerCustomer({
        name: registerName,
        email: registerEmail,
        password: registerPassword,
        fingerprint: getGuestId(),
      });

      // Auto login immediately
      const resp = await loginCustomer({ email: registerEmail, password: registerPassword });
      login(resp.token, {
        customerId: resp.customerId,
        name: resp.name,
        email: resp.email,
      });
      setSuccessMsg('Account created. You’re signed in.');
      setTimeout(() => {
        onClose();
        if (onSuccessRedirect) onSuccessRedirect();
      }, 600);
    } catch (err: any) {
      if (handleThrottle(err, 'network')) return;
      setErrorMsg(err.message || 'Registration failed. An account with this email may already exist.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      await generatePasswordOtp({ email: otpEmail });
      setOtpStep(2);
      setSuccessMsg('6-digit OTP has been generated and dispatched to your email.');
    } catch (err: any) {
      if (handleThrottle(err, 'otp')) return;
      setErrorMsg(err.message || 'Failed to dispatch OTP. Please check the email address.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      await resetPassword({
        email: otpEmail,
        otp: otpCode,
        newPassword: otpNewPassword,
      });
      setSuccessMsg('Password reset successfully! Please sign in with your new password.');
      setTimeout(() => {
        setActiveTab('login');
        setLoginEmail(otpEmail);
        setOtpStep(1);
        setOtpCode('');
        setOtpNewPassword('');
      }, 1500);
    } catch (err: any) {
      if (handleThrottle(err, 'network')) return;
      setErrorMsg(err.message || 'Failed to reset password. Verify your OTP.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#060505]/80 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className="w-full max-w-md md:max-w-3xl grid md:grid-cols-[1fr_28rem] border border-[#ef233c]/25 shadow-[10px_10px_0_0_#3a0a10] overflow-hidden animate-in fade-in zoom-in-95 duration-300"
        onClick={e => e.stopPropagation()}
      >
        {/* Side visual */}
        <aside className="hidden md:flex relative flex-col justify-end p-6 bg-[#7a0a14] overflow-hidden">
          <video
            className="absolute inset-0 w-full h-full object-cover"
            src="/media/auth-intruder.mp4"
            poster="/media/auth-intruder.jpg"
            autoPlay
            muted
            loop
            playsInline
          />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#060505] via-[#060505]/40 to-transparent" />
          <div aria-hidden className="absolute inset-0 scanlines opacity-60" />
          <div aria-hidden className="absolute inset-x-0 h-1/4 bg-gradient-to-b from-transparent via-[#ef233c]/15 to-transparent sweep-down" />
          <div className="relative">
            <span className="font-[family-name:var(--font-jp)] text-3xl font-black text-[#ef233c] text-glow">認証</span>
            <p className="mt-2 font-[family-name:var(--font-display)] uppercase text-xl font-bold text-[#f2efe9] leading-tight">
              Identify yourself, operator.
            </p>
            <p className="mt-2 text-xs text-[#8f8a85] leading-relaxed">
              Everyone else gets a 403.
            </p>
          </div>
        </aside>

        <div className="bg-[#141011] flex flex-col">
        {/* Top Header */}
        <div className="px-6 pt-5 pb-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 flex items-center justify-center bg-[#ef233c] text-[#060505] chamfer chamfer-sm">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="font-sans font-bold text-sm text-[#f2efe9] tracking-tight">
              Limitzz Console
            </span>
          </div>
          <button
            onClick={onClose}
            className="text-[#8f8a85] hover:text-[#f2efe9] p-1 hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Selection */}
        <div className="p-3 bg-[#0e0b0c] border-b border-white/[0.08]">
          <div className="grid grid-cols-3 gap-1 bg-[#141011] p-1 border border-white/[0.06] text-xs font-medium">
            <button
              onClick={() => handleTabChange('login')}
              className={`py-2 px-2 flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'login'
                  ? 'bg-[#261c1e] text-[#f2efe9] font-semibold'
                  : 'text-[#8f8a85] hover:text-[#f2efe9]'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
            <button
              onClick={() => handleTabChange('register')}
              className={`py-2 px-2 flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'register'
                  ? 'bg-[#261c1e] text-[#f2efe9] font-semibold'
                  : 'text-[#8f8a85] hover:text-[#f2efe9]'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Register</span>
            </button>
            <button
              onClick={() => handleTabChange('otp')}
              className={`py-2 px-2 flex items-center justify-center gap-1.5 transition-all ${
                activeTab === 'otp'
                  ? 'bg-[#261c1e] text-[#f2efe9] font-semibold'
                  : 'text-[#8f8a85] hover:text-[#f2efe9]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Reset Password</span>
            </button>
          </div>
        </div>

        {/* Notifications */}
        {throttle && secondsLeft > 0 && (
          <div className="mx-6 mt-4 p-3 border-l-2 border-[#ff5a36] bg-[#ff5a36]/[0.07] text-xs flex items-start gap-3" role="status" aria-live="polite">
            <Timer className="w-4 h-4 text-[#ff5a36] shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold text-[#f2efe9]">{THROTTLE_HEADLINE[throttle.scope]}</p>
              <p className="mt-0.5 text-[#c9c4bd]">
                Try again in <span className="font-mono text-[#ff5a36] tabular-nums">{formatCountdown(secondsLeft)}</span>.{' '}
                {throttle.scope === 'lockout' && 'The lock clears on its own; nothing else is needed.'}
              </p>
              <p className="mt-1 text-[11px] text-[#8f8a85]">{throttle.detail}</p>
            </div>
          </div>
        )}
        {errorMsg && (
          <div className="mx-6 mt-4 p-3 border-l-2 border-[#f43f5e] bg-[#93000a]/15 text-xs text-[#ffdad6] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#f43f5e] shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div className="mx-6 mt-4 p-3 bg-[#003824]/30 border border-[#4edea3]/40 text-xs text-[#4edea3] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Form Body */}
        <div className="p-6">
          {/* TAB 1: SIGN IN */}
          {activeTab === 'login' && (
            <form onSubmit={handleLoginSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="field-label">Operator Email</label>
                <input
                  type="email"
                  required
                  placeholder="sre@example.com"
                  value={loginEmail}
                  onChange={e => setLoginEmail(e.target.value)}
                  className="field"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="field-label">Account Password</label>
                  <button
                    type="button"
                    onClick={() => handleTabChange('otp')}
                    className="text-[11px] text-[#ff5a36] hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={loginPassword}
                  onChange={e => setLoginPassword(e.target.value)}
                  className="field"
                />
              </div>

              <button
                type="submit"
                disabled={loading || isBlocked('lockout')}
                className="mt-2 w-full py-2.5 bg-[#ef233c] hover:bg-[#ff3b52] press active:bg-[#b5121b] text-[#060505] font-semibold text-xs transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <span>{isBlocked('lockout') ? lockedLabel : loading ? 'Authenticating...' : 'Sign In & Issue Session'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <p className="text-[10.5px] text-[#77716c] text-center">
                For your security, 5 failed attempts lock sign-in for 15 minutes.
              </p>
            </form>
          )}

          {/* TAB 2: REGISTER */}
          {activeTab === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="field-label">Full Name / Identity</label>
                <input
                  type="text"
                  required
                  placeholder="Alex Thorne"
                  value={registerName}
                  onChange={e => setRegisterName(e.target.value)}
                  className="field"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="field-label">Work Email Address</label>
                <input
                  type="email"
                  required
                  placeholder="operator@company.com"
                  value={registerEmail}
                  onChange={e => setRegisterEmail(e.target.value)}
                  className="field"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="field-label">Secure Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder="••••••••••••"
                  value={registerPassword}
                  onChange={e => setRegisterPassword(e.target.value)}
                  className="field"
                />
              </div>

              <button
                type="submit"
                disabled={loading || isBlocked('signup')}
                className="mt-2 w-full py-2.5 bg-[#ef233c] hover:bg-[#ff3b52] press active:bg-[#b5121b] text-[#060505] font-semibold text-xs transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <span>{isBlocked('signup') ? lockedLabel : loading ? 'Registering...' : 'Create Account & Start Session'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <p className="text-[10px] leading-relaxed text-[#77716c]">
                To stop mass sign-ups we check how many accounts come from one device or network, using a hashed,
                low-detail device summary (no tracking across sites).
              </p>
            </form>
          )}

          {/* TAB 3: PASSWORD RESET RECOVERY */}
          {activeTab === 'otp' && (
            <div className="flex flex-col gap-4">
              {otpStep === 1 ? (
                <form onSubmit={handleSendOtp} className="flex flex-col gap-4">
                  <div className="p-3 bg-[#261c1e]/60 border border-white/[0.08] text-xs flex items-start gap-2.5">
                    <KeyRound className="w-4 h-4 text-[#ef233c] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-[#f2efe9]">Password Reset Verification</span>
                      <p className="text-[11px] text-[#8f8a85] mt-0.5 leading-relaxed">
                        Enter your registered account email below. We will send a secure 6-digit one-time password (OTP) to verify your identity and allow you to set a new password.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="field-label">Account Registered Email</label>
                    <input
                      type="email"
                      required
                      placeholder="operator@company.com"
                      value={otpEmail}
                      onChange={e => setOtpEmail(e.target.value)}
                      className="field"
                    />
                    <p className="text-[11px] text-[#77716c]">
                      A 6-digit verification code will be dispatched to this inbox (valid for 5 minutes). You can request up to 3
                      codes every 15 minutes.
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || isBlocked('otp')}
                    className="w-full py-2.5 bg-[#ef233c] hover:bg-[#ff3b52] press text-[#060505] font-semibold text-xs transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <span>{isBlocked('otp') ? lockedLabel : loading ? 'Sending Code...' : 'Send Password Reset Code'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className="flex flex-col gap-4">
                  <div className="p-3 bg-[#261c1e]/60 border border-white/[0.08] text-xs flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#4edea3] shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-[#f2efe9]">Enter Verification Code</span>
                      <p className="text-[11px] text-[#8f8a85] mt-0.5 leading-relaxed">
                        Check your inbox at <strong className="text-[#f2efe9] font-mono">{otpEmail}</strong> for the 6-digit code. Then choose your new password.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="field-label">6-Digit Verification Code</label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      placeholder="123456"
                      value={otpCode}
                      onChange={e => setOtpCode(e.target.value)}
                      className="field text-sm font-mono tracking-widest"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="field-label">New Account Password (min 8 chars)</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      placeholder="••••••••••••"
                      value={otpNewPassword}
                      onChange={e => setOtpNewPassword(e.target.value)}
                      className="field"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setOtpStep(1)}
                      className="py-2 px-3 bg-[#261c1e] text-[#8f8a85] hover:text-[#f2efe9] text-xs font-medium"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading || isBlocked()}
                      className="flex-1 py-2.5 bg-[#ef233c] hover:bg-[#ff3b52] press text-[#060505] font-semibold text-xs transition-all disabled:opacity-50"
                    >
                      {isBlocked() ? lockedLabel : loading ? 'Updating Password...' : 'Verify & Set New Password'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
        </div>
      </div>
    </div>
  );
};
