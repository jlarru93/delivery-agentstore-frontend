import { HttpBackend, HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment as env } from 'src/environments/environment';

export interface MerchantSignupRequest {
  business_type: string;
  business_name: string;
  business_ruc?: string | null;
  business_address: string;
  business_district: string;
  contact_name: string;
  contact_role?: string | null;
  contact_email: string;
  contact_phone: string;
  terms_accepted: true;
}

export interface MerchantSignupResponse {
  request_id: string;
  requested_at: string;
  status: 'PENDING_REVIEW';
}

/**
 * Registro público de comercios (mismo endpoint que piwi.pe/#/comercios/registro, delivery-store-backend).
 * Usa HttpBackend para saltarse el JWTInterceptor: quien se registra todavía no tiene sesión y el endpoint es público.
 */
@Injectable({ providedIn: 'root' })
export class MerchantSignupService {
  private readonly http: HttpClient;

  constructor(backend: HttpBackend) {
    this.http = new HttpClient(backend);
  }

  signup(payload: MerchantSignupRequest): Observable<MerchantSignupResponse> {
    return this.http
      .post<{ data: MerchantSignupResponse }>(`${env.url.store_banckEnd}/merchant/signup-request/public`, payload)
      .pipe(map(({ data }) => data));
  }
}
