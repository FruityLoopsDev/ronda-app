import { Auth } from './auth.js';

// Cliente base para consumir la API Serverless en Vercel
class ApiClient {
  private get baseUrl(): string {
    return ((import.meta as any).env?.VITE_VERCEL_API_URL || '').replace(/\/+$/, '');
  }

  get isConfigured(): boolean {
    return !!this.baseUrl;
  }

  async get<T>(endpoint: string): Promise<T> {
    if (!this.isConfigured) {
      throw new Error('VITE_VERCEL_API_URL no está configurada.');
    }

    const token = await Auth.getIdToken();
    if (!token) {
      throw new Error('Usuario no autenticado (falta idToken).');
    }

    const url = `${this.baseUrl}${endpoint}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      signal: AbortSignal.timeout(6000)
    });

    const responseText = await response.text();
    let responseData: any;
    try {
      responseData = JSON.parse(responseText);
    } catch {
      responseData = { message: responseText };
    }

    if (!response.ok) {
      throw new Error(
        responseData.error?.message ||
        responseData.error ||
        responseData.message ||
        `HTTP error! status: ${response.status}`
      );
    }

    return responseData as T;
  }

  async post<T>(endpoint: string, body: any): Promise<T> {
    if (!this.isConfigured) {
      throw new Error('VITE_VERCEL_API_URL no está configurada.');
    }

    const token = await Auth.getIdToken();
    if (!token) {
      throw new Error('Usuario no autenticado (falta idToken).');
    }

    const url = `${this.baseUrl}${endpoint}`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        // Timeout de 6s: evita que peticiones colgadas/frías hacia Vercel congelen la UI.
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify(body)
      });

      const responseText = await response.text();
      let responseData: any;

      try {
        responseData = JSON.parse(responseText);
      } catch {
        responseData = { message: responseText };
      }

      if (!response.ok) {
        throw new Error(
          responseData.error?.message ||
          responseData.error ||
          responseData.message ||
          `HTTP error! status: ${response.status}`
        );
      }

      return responseData as T;
    } catch (error) {
      console.error(`[ApiClient] Error en POST ${endpoint}:`, error);
      throw error;
    }
  }
}

export const API = new ApiClient();
