import { getToken, markExpired } from '../session.js';
import { createApi } from './client.js';

// Pentru ecranele care lucrează doar online. Motorul offline are clientul lui, cu X-Device-Id.
export const api = createApi({ getToken, onUnauthenticated: markExpired });
