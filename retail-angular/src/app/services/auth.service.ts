import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, throwError } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import { environment } from '../../environments/environment';

class AuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly rawMessage?: string
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

interface LoginRequest {
  username: string;
  password: string;
}

interface LoginResponse {
  accessJwt: string;
  refreshJwt: string;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly apiUrl = environment.apiUrl;

  private isAuthenticatedSubject = new BehaviorSubject<boolean>(this.hasToken());
  public isAuthenticated$ = this.isAuthenticatedSubject.asObservable();

  private currentUserSubject = new BehaviorSubject<string | null>(this.getStoredUsername());
  public currentUser$ = this.currentUserSubject.asObservable();

  private userInfoSubject = new BehaviorSubject<any>(this.getStoredUserInfo());
  public userInfo$ = this.userInfoSubject.asObservable();

  constructor(private http: HttpClient) { }

  private hasToken(): boolean {
    return !!localStorage.getItem('authToken');
  }

  private getStoredUsername(): string | null {
    return localStorage.getItem('username');
  }

  private getStoredUserInfo(): any {
    const userInfo = localStorage.getItem('userInfo');
    return userInfo ? JSON.parse(userInfo) : null;
  }

  private decodeJWT(token: string): any {
    try {
      const base64Url = token.split('.')[1];
      const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
      const jsonPayload = decodeURIComponent(atob(base64).split('').map(function (c) {
        return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
      }).join(''));
      return JSON.parse(jsonPayload);
    } catch (error) {
      console.error('Error decoding JWT:', error);
      return null;
    }
  }

  login(username: string, password: string): Observable<boolean> {
    const request: LoginRequest = { username, password };

    return this.http.post<LoginResponse>(`${this.apiUrl}/authenticate`, request).pipe(
      map(response => {
        if (response.accessJwt) {
          localStorage.setItem('authToken', response.accessJwt);
          localStorage.setItem('refreshToken', response.refreshJwt);
          localStorage.setItem('username', username);

          const decodedToken = this.decodeJWT(response.accessJwt);
          if (decodedToken) {
            localStorage.setItem('userInfo', JSON.stringify(decodedToken));
            this.userInfoSubject.next(decodedToken);
          }

          this.isAuthenticatedSubject.next(true);
          this.currentUserSubject.next(username);
          return true;
        }
        return false;
      }),
      catchError(error => {
        console.error('Login error:', error);
        const rawMessage = error?.error?.message || error?.message || 'Login failed';
        const status = typeof error?.status === 'number' ? error.status : undefined;
        return throwError(() => new AuthError(rawMessage, status, rawMessage));
      })
    );
  }

  logout(): void {
    localStorage.removeItem('authToken');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('username');
    localStorage.removeItem('userInfo');
    this.isAuthenticatedSubject.next(false);
    this.currentUserSubject.next(null);
    this.userInfoSubject.next(null);
  }

  isAuthenticated(): boolean {
    return this.hasToken();
  }

  getCurrentUser(): string | null {
    return this.getStoredUsername();
  }
}
