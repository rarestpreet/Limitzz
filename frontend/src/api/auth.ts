import { apiFetch } from './client';
import { collectDeviceSignals } from '../utils/deviceSignals';
import {
  LoginRequest,
  LoginResponse,
  OtpRequest,
  PasswordResetRequest,
  RegisterRequest,
  UserProfile,
} from '../types/auth';

export async function loginCustomer(payload: LoginRequest): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function registerCustomer(payload: RegisterRequest): Promise<UserProfile> {
  // Hashed, low-detail device summary to stop mass sign-ups (disclosed on the sign-up form)
  const signal = await collectDeviceSignals({ consent: true });
  return apiFetch<UserProfile>('/auth/register', {
    method: 'POST',
    headers: signal ? { 'X-Device-Signals': signal } : undefined,
    body: JSON.stringify(payload),
  });
}

export async function generatePasswordOtp(payload: OtpRequest): Promise<string> {
  return apiFetch<string>('/auth/password-otp-generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function resetPassword(payload: PasswordResetRequest): Promise<string> {
  return apiFetch<string>('/auth/password-reset', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function logoutCustomer(): Promise<string> {
  try {
    return await apiFetch<string>('/auth/logout', {
      method: 'POST',
    });
  } finally {
    localStorage.removeItem('limitzz_token');
    localStorage.removeItem('limitzz_user');
    window.dispatchEvent(new Event('limitzz_auth_change'));
  }
}

export async function getCurrentCustomer(): Promise<UserProfile> {
  return apiFetch<UserProfile>('/customers/me');
}
