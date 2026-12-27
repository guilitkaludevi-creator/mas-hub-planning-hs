import { useCallback, useEffect, useState } from 'react';
import type { CorpsMetier } from '../types/overtime';

const TRACKED_IDS_KEY = 'chronoglace_tracked_ids_v1';
const LAST_PROFILE_KEY = 'chronoglace_last_employee_v1';
const TRACKED_APPS_KEY = 'chronoglace_tracked_apps_v1';

export interface SavedEmployeeProfile {
  nom: string;
  prenom: string;
  service: string;
  corpsMetier: CorpsMetier | 'Autre';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function useLocalTracker() {
  const [trackedIds, setTrackedIds] = useState<string[]>(() =>
    readJson<string[]>(TRACKED_IDS_KEY, [])
  );
  const [trackedApplicationIds, setTrackedApplicationIds] = useState<string[]>(() =>
    readJson<string[]>(TRACKED_APPS_KEY, [])
  );
  const [lastProfile, setLastProfile] = useState<SavedEmployeeProfile>(() => {
    const parsed = readJson<Partial<SavedEmployeeProfile>>(LAST_PROFILE_KEY, {});
    return {
      nom: parsed.nom || '',
      prenom: parsed.prenom || '',
      service: parsed.service || '',
      corpsMetier:
        parsed.corpsMetier === 'AS' ||
        parsed.corpsMetier === 'IDE' ||
        parsed.corpsMetier === 'AES' ||
        parsed.corpsMetier === 'AMP' ||
        parsed.corpsMetier === 'Educateur' ||
        parsed.corpsMetier === 'Autre'
          ? parsed.corpsMetier
          : 'AS'
    };
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(TRACKED_IDS_KEY, JSON.stringify(trackedIds));
    } catch {
      // Stockage local indisponible
    }
  }, [trackedIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TRACKED_APPS_KEY, JSON.stringify(trackedApplicationIds));
    } catch {
      // Stockage local indisponible
    }
  }, [trackedApplicationIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_PROFILE_KEY, JSON.stringify(lastProfile));
    } catch {
      // Stockage local indisponible
    }
  }, [lastProfile]);

  const pinTrackedId = useCallback((id: string) => {
    setTrackedIds((prev) => (prev.includes(id) ? prev : [id, ...prev]));
  }, []);

  const unpinTrackedId = useCallback((id: string) => {
    setTrackedIds((prev) => prev.filter((item) => item !== id));
  }, []);

  const pinTrackedApplicationId = useCallback((id: string) => {
    setTrackedApplicationIds((prev) => (prev.includes(id) ? prev : [id, ...prev]));
  }, []);

  const saveEmployeeProfile = useCallback(
    (profile: SavedEmployeeProfile) => {
      const nextNom = profile.nom.trim().toUpperCase();
      const nextPrenom = profile.prenom.trim();
      const prevNom = lastProfile.nom.trim().toUpperCase();
      const prevPrenom = lastProfile.prenom.trim().toLowerCase();
      if (
        prevNom &&
        prevPrenom &&
        (prevNom !== nextNom || prevPrenom !== nextPrenom.toLowerCase())
      ) {
        setTrackedIds([]);
        setTrackedApplicationIds([]);
      }
      setLastProfile({
        nom: nextNom,
        prenom: nextPrenom,
        service: profile.service.trim(),
        corpsMetier: profile.corpsMetier
      });
    },
    [lastProfile.nom, lastProfile.prenom]
  );

  const clearEmployeeProfile = useCallback(() => {
    setLastProfile({
      nom: '',
      prenom: '',
      service: '',
      corpsMetier: 'AS'
    });
    setTrackedIds([]);
    setTrackedApplicationIds([]);
  }, []);

  return {
    trackedIds,
    trackedApplicationIds,
    lastProfile,
    pinTrackedId,
    unpinTrackedId,
    pinTrackedApplicationId,
    saveEmployeeProfile,
    clearEmployeeProfile
  };
}
