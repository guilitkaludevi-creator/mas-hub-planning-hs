import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDG3x_s1klFq_DuG_vuzFCMcDrunjl6I5c',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'heures-sup-bce94.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'heures-sup-bce94',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'heures-sup-bce94.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '490786850945',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:490786850945:web:ff3f1649bfca8c504b6580',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || 'G-N6KEEJTQRV'
};

export const FIRESTORE_DATABASE_ID = 'heures-sup-db';

// Empreintes salées (aucun e-mail personnel en clair dans le dépôt public).
// La sécurité réelle est appliquée côté serveur par firestore.rules.
const AUTHORIZED_ADMIN_HASHES = [
  '4ca3b4e3',
  '7650c8ca',
  'd07bb446',
  '0be498f9',
  'e9267dc6',
  '7fad8707',
  '682717ba',
  '3db08c5f'
];

function hashAdminEmail(email: string): string {
  const input = 'heures-sup-rbac-v1:' + email.trim().toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = 'fr';
export const db = getFirestore(app, FIRESTORE_DATABASE_ID);

export function isAuthorizedAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return AUTHORIZED_ADMIN_HASHES.includes(hashAdminEmail(email));
}
