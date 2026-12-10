import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map, Observable, of, switchMap } from 'rxjs';

export type PartyType = 'INDIVIDUAL' | 'LEGAL_ENTITY';

export type DocumentType =
  | 'CERERE_RECEPTIE_PJ'
  | 'DECLARATIE_O600_PJ'
  | 'CONTRACT_EXECUTIE_PJ'
  | 'CERERE_RECEPTIE_PF'
  | 'DECLARATIE_O600_PF'
  | 'CONTRACT_EXECUTIE_PF'
  | 'BORDEROU';

export interface DocumentRequest {
  partyType: PartyType;
  documentTypeSet: DocumentType[];
  fields: Record<string, string>;
  additionalFields_cerereReceptie: Record<string, string>;
  additionalFields_declaratieU2: Record<string, string>;
  additionalFields_contractExecutie: Record<string, string>;
}

export interface PageResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
  first: boolean;
  last: boolean;
}

type PageMetadata = Pick<PageResponse<unknown>, 'totalElements' | 'totalPages' | 'size' | 'number'>;

type StoredPage<T> = { content: T[] } & (PageMetadata | { page: PageMetadata });

export interface BorderouEntry {
  id: number;
  entryNumber: number;
  obligationIndex: number;
  borderouReference: string | null;
  createdDate: string;
  obligation: string;
  entityName: string;
  documentInfo: string;
  paymentInfo: string;
}

export interface RegistryEntry {
  id: number;
  registryNumber: number | null;
  registrationDate: string;
  obligations: string;
  entityName: string;
  providerInfo: string;
  contractInfo: string;
  cadastralBookInfo: string;
  invoiceInfo: string;
  observations: string;
}

export interface WorkOutcomeRegistryEntry {
  id: number;
  registryYear: number;
  registryNumber: number;
  workDecision: string;
  ocpiRegistration: string;
  obligations: string;
  contractInfo: string;
  ocpiDecision: string;
  observations: string;
}

export interface GeneratedZip {
  blob: Blob;
  filename: string;
  savedPath: string | null;
}

@Injectable({ providedIn: 'root' })
export class TopconApiService {
  private readonly apiUrl = 'http://localhost:8080/api';

  constructor(private readonly http: HttpClient) {}

  generateDocuments(request: DocumentRequest): Observable<HttpResponse<Blob>> {
    return this.http.post(`${this.apiUrl}/documents/generate`, request, {
      observe: 'response',
      responseType: 'blob',
    });
  }

  getBorderou(page: number, size: number): Observable<PageResponse<BorderouEntry>> {
    return this.getStoredPage('borderou', page, size, ['entryNumber,asc', 'obligationIndex,asc', 'id,asc']);
  }

  getRegistry(page: number | 'last', size: number): Observable<PageResponse<RegistryEntry>> {
    return this.getStoredPage('registry', page, size, ['registryNumber,asc', 'id,asc']);
  }

  getWorkOutcomes(page: number | 'last', size: number): Observable<PageResponse<WorkOutcomeRegistryEntry>> {
    return this.getStoredPage('work-outcomes', page, size, ['registryYear,asc', 'registryNumber,asc']);
  }

  toGeneratedZip(response: HttpResponse<Blob>): GeneratedZip {
    return {
      blob: response.body ?? new Blob([], { type: 'application/zip' }),
      filename: this.getFilename(response) ?? 'generated-documents.zip',
      savedPath: response.headers.get('X-Generated-File-Path'),
    };
  }

  private getStoredPage<T>(path: string, page: number | 'last', size: number, sort: string[]): Observable<PageResponse<T>> {
    if (page === 'last') {
      return this.getStoredPage<T>(path, 0, size, sort).pipe(
        switchMap((firstPage) => firstPage.last
          ? of(firstPage)
          : this.getStoredPage<T>(path, firstPage.totalPages - 1, size, sort)),
      );
    }

    const params = new HttpParams({ fromObject: { page, size, sort } });
    return this.http.get<StoredPage<T>>(`${this.apiUrl}/stored-data/${path}`, { params }).pipe(
      map((response) => {
        const metadata = 'page' in response ? response.page : response;
        return {
          content: response.content,
          number: metadata.number,
          size: metadata.size,
          totalElements: metadata.totalElements,
          totalPages: metadata.totalPages,
          first: metadata.number === 0,
          last: metadata.number + 1 >= metadata.totalPages,
        };
      }),
    );
  }

  private getFilename(response: HttpResponse<Blob>): string | null {
    const disposition = response.headers.get('Content-Disposition');
    const match = disposition?.match(/filename="?([^"]+)"?/i);
    return match?.[1] ?? null;
  }
}
