import { useEffect, useState } from 'react';
import api from './api';

export interface RestaurantSettings {
  restaurantName: string;
  taxRate: number;
  currency: string;
  enableNotifications: boolean;
  enableSounds: boolean;
  autoConfirmOrders: boolean;
  showPrepTime: boolean;
  darkMode: boolean;
}

export const DEFAULT_SETTINGS: RestaurantSettings = {
  restaurantName: 'RestoPOS',
  taxRate: 5,
  currency: '₹',
  enableNotifications: true,
  enableSounds: true,
  autoConfirmOrders: false,
  showPrepTime: true,
  darkMode: true,
};

export function readRestaurantSettings(): RestaurantSettings {
  try {
    const saved = JSON.parse(localStorage.getItem('pos_settings') || '{}');
    const settings = { ...DEFAULT_SETTINGS, ...saved };
    settings.taxRate = Number.isFinite(settings.taxRate) && settings.taxRate >= 0 && settings.taxRate <= 100
      ? settings.taxRate : DEFAULT_SETTINGS.taxRate;
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function useRestaurantSettings() {
  const [settings, setSettings] = useState(readRestaurantSettings);
  useEffect(() => {
    const refresh = () => setSettings(readRestaurantSettings());
    window.addEventListener('pos:settings-changed', refresh);
    window.addEventListener('storage', refresh);
    void api.get<Pick<RestaurantSettings, 'restaurantName' | 'taxRate' | 'autoConfirmOrders'>>('/api/settings', { noAuth: true })
      .then(saved => {
        localStorage.setItem('pos_settings', JSON.stringify({ ...readRestaurantSettings(), ...saved }));
        window.dispatchEvent(new Event('pos:settings-changed'));
      }).catch(() => {});
    return () => {
      window.removeEventListener('pos:settings-changed', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  return settings;
}
