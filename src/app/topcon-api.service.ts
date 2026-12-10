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
  archivedAt: string | null;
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
  archivedAt: string | null;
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
  archivedAt: string | null;
  registryYear: number;
  registrationDate: string | null;
  registryNumber: number;
  workDecision: string;
  ocpiRegistration: string;
  obligations: string;
  contractInfo: string;
  ocpiDecision: string;
  observations: string;
}

export type StoredTable = 'borderou' | 'registry' | 'work-outcomes';

export interface EntryRevision {
  id: number;
  savedAt: string;
  fields: Record<string, string | null>;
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

  getBorderou(page: number, size: number, archived = false): Observable<PageResponse<BorderouEntry>> {
    return this.getStoredPage('borderou', page, size, ['entryNumber,asc', 'obligationIndex,asc', 'id,asc'], archived);
  }

  getRegistry(page: number | 'last', size: number, archived = false): Observable<PageResponse<RegistryEntry>> {
    return this.getStoredPage('registry', page, size, ['registryNumber,asc', 'id,asc'], archived);
  }

  getWorkOutcomes(page: number | 'last', size: number, archived = false): Observable<PageResponse<WorkOutcomeRegistryEntry>> {
    return this.getStoredPage('work-outcomes', page, size, ['registryYear,asc', 'registryNumber,asc'], archived);
  }

  updateEntry(table: StoredTable, id: number, fields: Record<string, string | null>): Observable<void> {
    return this.http.put<void>(`${this.apiUrl}/stored-data/${table}/${id}`, fields);
  }

  archiveEntry(table: StoredTable, id: number): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/stored-data/${table}/${id}/archive`, null);
  }

  restoreEntry(table: StoredTable, id: number): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/stored-data/${table}/${id}/restore`, null);
  }

  getEntryHistory(table: StoredTable, id: number, page: number): Observable<PageResponse<EntryRevision>> {
    return this.getStoredPage(`${table}/${id}/history`, page, 10, ['id,desc']);
  }

  restoreRevision(table: StoredTable, id: number, revisionId: number): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/stored-data/${table}/${id}/history/${revisionId}/restore`, null);
  }

  toGeneratedZip(response: HttpResponse<Blob>): GeneratedZip {
    return {
      blob: response.body ?? new Blob([], { type: 'application/zip' }),
      filename: this.getFilename(response) ?? 'generated-documents.zip',
      savedPath: response.headers.get('X-Generated-File-Path'),
    };
  }

  private getStoredPage<T>(path: string, page: number | 'last', size: number, sort: string[], archived = false): Observable<PageResponse<T>> {
    if (page === 'last') {
      return this.getStoredPage<T>(path, 0, size, sort, archived).pipe(
        switchMap((firstPage) => firstPage.last
          ? of(firstPage)
          : this.getStoredPage<T>(path, firstPage.totalPages - 1, size, sort, archived)),
      );
    }

    const params = new HttpParams({ fromObject: { page, size, sort, ...(archived ? { archived } : {}) } });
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
