import { initializeApp } from 'firebase/app';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: "AIzaSyCsCJTVpGQx_iKaDWNiPIQNN8kkqjL-wqk",
  authDomain: "gen-lang-client-0326807319.firebaseapp.com",
  projectId: "gen-lang-client-0326807319",
  storageBucket: "gen-lang-client-0326807319.firebasestorage.app",
  messagingSenderId: "84867870491",
  appId: "1:84867870491:web:67c4a94fafb6d860d72dbe"
};

const DATABASE_ID = "ai-studio-evolutigas-2a6fcafb-73f2-4edd-8b98-829753e08af1";

export const app = initializeApp(firebaseConfig);

let db: Firestore;
try {
  db = initializeFirestore(
    app,
    {
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    },
    DATABASE_ID
  );
} catch {
  db = initializeFirestore(
    app,
    { ignoreUndefinedProperties: true },
    DATABASE_ID
  );
}

export { db };

export function isFirestoreQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as { code?: unknown }).code || '').toLowerCase();
  const msg = String((err as { message?: unknown }).message || '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota') ||
    msg.includes('429')
  );
}

export function stripUndefined<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

