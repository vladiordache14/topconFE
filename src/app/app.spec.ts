import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    })
      .compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the document generation UI', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Generare documente');
  });

  it('opens both registers on their last page with the latest work at the bottom', () => {
    const fixture = TestBed.createComponent(App);
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:8080/api/stored-data';
    const metadata = { size: 20, totalElements: 22, totalPages: 2, number: 0 };
    fixture.detectChanges();

    const borderou = http.expectOne(({ url }) => url === `${api}/borderou`);
    expect(borderou.request.params.get('page')).toBe('0');
    expect(borderou.request.params.getAll('sort')).toEqual(['entryNumber,asc', 'obligationIndex,asc', 'id,asc']);
    borderou.flush({
      content: [{ id: 17, entryNumber: 4098, obligationIndex: 2, borderouReference: '4098/2' }],
      ...metadata,
    });

    for (const [route, sort] of [
      ['registry', ['registryNumber,asc', 'id,asc']],
      ['work-outcomes', ['registryYear,asc', 'registryNumber,asc']],
    ] as const) {
      const first = http.expectOne(({ url }) => url === `${api}/${route}`);
      expect(first.request.params.get('page')).toBe('0');
      expect(first.request.params.getAll('sort')).toEqual(sort);
      first.flush({ content: [], page: metadata });

      const last = http.expectOne(({ url }) => url === `${api}/${route}`);
      expect(last.request.params.get('page')).toBe('1');
      expect(last.request.params.getAll('sort')).toEqual(sort);
      last.flush({
        content: [
          { id: 102, registryNumber: 21, registryYear: 2026 },
          { id: 103, registryNumber: 22, registryYear: 2026 },
        ],
        page: { ...metadata, number: 1 },
      });
    }
    fixture.detectChanges();

    const sections = fixture.nativeElement.querySelectorAll('.tables-column .panel') as NodeListOf<HTMLElement>;
    expect(sections[0].querySelector('tbody td')?.textContent?.trim()).toBe('4098/2');
    for (const section of [sections[1], sections[2]]) {
      const numbers = section.querySelectorAll('tbody tr td:first-child');
      expect(Array.from(numbers, (cell) => cell.textContent.trim())).toEqual(['21', '22']);
      expect(section.textContent).toContain('Pagina 2 / 2');
    }

    const pageButtons = sections[2].querySelectorAll<HTMLButtonElement>('.pagination button');
    expect(pageButtons[1].disabled).toBe(true);
    pageButtons[0].click();
    const previous = http.expectOne(({ url }) => url === `${api}/work-outcomes`);
    expect(previous.request.params.get('page')).toBe('0');
    fixture.detectChanges();
    expect(sections[2].querySelector('table')?.getAttribute('aria-busy')).toBe('true');
    expect(sections[2].querySelector('tbody tr:last-child td')?.textContent.trim()).toBe('22');
    previous.flush({ content: [], page: metadata });
    fixture.detectChanges();
    expect(sections[2].textContent).toContain('Pagina 1 / 2');
    expect(pageButtons[0].disabled).toBe(true);
    http.verify();
  });

  it('switches customer fields and sends the template keys for each party type', () => {
    const fixture = TestBed.createComponent(App);
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:8080/api';
    fixture.detectChanges();
    for (const route of ['borderou', 'registry', 'work-outcomes']) {
      http.expectOne(({ url }) => url === `${api}/stored-data/${route}`).flush({
        content: [],
        page: { number: 0, size: 20, totalElements: 0, totalPages: 0 },
      });
    }

    const app = fixture.componentInstance;
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[formControlName="cif"]')).not.toBeNull();
    expect(element.querySelector('[formControlName="cnp"]')).toBeNull();
    app.form.patchValue({
      companyName: 'Firma Exemplu',
      companyAddress: 'Sediu de test',
      cif: '12345678',
      companyFoundedOn: '2021-06-05',
      representativeSeries: 'BV',
      obligations: 'Documentație cadastrală',
    });
    app.generate();
    const company = http.expectOne(`${api}/documents/generate`);
    expect(company.request.body.fields).toMatchObject({ '${entity_name}': 'Firma Exemplu', '${cif}': '12345678' });
    expect(company.request.body.additionalFields_contractExecutie).toMatchObject({
      '${cui}': '12345678',
      '${entity_adress}': 'Sediu de test',
      '${data_infintare}': '2021-06-05',
    });
    expect(company.request.body.additionalFields_declaratieU2['${series}']).toBe('BV');
    company.flush(new Blob(), { status: 400, statusText: 'Test response' });

    const partyRadios = element.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    partyRadios[1].click();
    fixture.detectChanges();
    expect(element.querySelector('[formControlName="cnp"]')).not.toBeNull();
    expect(element.querySelector('[formControlName="cif"]')).toBeNull();
    app.toggleDocument('CONTRACT_EXECUTIE_PF', false);
    app.toggleDocument('DECLARATIE_O600_PF', false);
    fixture.detectChanges();
    expect(element.querySelector('[formControlName="executionPrice"]')).toBeNull();
    expect(element.querySelector('[formControlName="measurmentDate"]')).toBeNull();
    expect(element.querySelector('[formControlName="uat"]')).not.toBeNull();

    app.form.patchValue({
      individualName: 'Client Exemplu',
      cnp: '1234567890123',
      series: 'BV',
      number: '123456',
      uat: 'Râșnov',
      localitate: 'Râșnov',
    });
    app.generate();
    const individual = http.expectOne(`${api}/documents/generate`);
    expect(individual.request.body.documentTypeSet).toEqual(['CERERE_RECEPTIE_PF']);
    expect(individual.request.body.fields).toMatchObject({
      '${entity_name}': 'Client Exemplu', '${cnp}': '1234567890123', '${serie_buletin}': 'BV',
    });
    expect(individual.request.body.fields).not.toHaveProperty('${cif}');
    expect(individual.request.body.additionalFields_cerereReceptie).toMatchObject({
      '${UAT}': 'Râșnov', '${localitate}': 'Râșnov',
    });
    individual.flush(new Blob(), { status: 400, statusText: 'Test response' });
    http.verify();
  });

  it('edits an outcome and returns to a valid page after archiving its last row', () => {
    const fixture = TestBed.createComponent(App);
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:8080/api/stored-data';
    const outcomeUrl = `${api}/work-outcomes`;
    const outcome = { id: 21, registryNumber: 21, registryYear: 2026, registrationDate: '2026-01-02' };
    const firstPage = { size: 20, totalElements: 21, totalPages: 2, number: 0 };
    const lastPage = { ...firstPage, number: 1 };

    fixture.detectChanges();
    for (const route of ['borderou', 'registry']) {
      http.expectOne(({ url }) => url === `${api}/${route}`).flush({
        content: [],
        page: { ...firstPage, totalElements: 0, totalPages: 0 },
      });
    }
    http.expectOne(({ url }) => url === outcomeUrl).flush({ content: [], page: firstPage });
    http.expectOne(({ url }) => url === outcomeUrl).flush({ content: [outcome], page: lastPage });
    fixture.detectChanges();

    const section = fixture.nativeElement.querySelector('.tables-column .panel:last-child') as HTMLElement;
    const dialog = fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;
    // jsdom does not implement the modal dialog methods.
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => {
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
    };
    section.querySelector<HTMLButtonElement>('.row-actions button:first-child')?.click();
    fixture.detectChanges();
    expect(dialog.open).toBe(true);
    const decisionLabel = Array.from(dialog.querySelectorAll('label'))
      .find((label) => label.textContent?.includes('Decizia OCPI/ANCPI'));
    const decision = decisionLabel?.querySelector('textarea') as HTMLTextAreaElement;
    decision.value = 'Admis';
    decision.dispatchEvent(new Event('input'));
    dialog.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
    const update = http.expectOne({ method: 'PUT', url: `${outcomeUrl}/21` });
    expect(update.request.body).toMatchObject({ registrationDate: '2026-01-02', ocpiDecision: 'Admis' });
    expect(update.request.body).not.toHaveProperty('registryNumber');
    update.flush({ ...outcome, ocpiDecision: 'Admis' });
    http.expectOne(({ url }) => url === outcomeUrl).flush({
      content: [{ ...outcome, ocpiDecision: 'Admis' }],
      page: lastPage,
    });
    fixture.detectChanges();
    expect(section.textContent).toContain('Admis');
    expect(dialog.open).toBe(false);

    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    try {
      const archiveButton = Array.from(section.querySelectorAll<HTMLButtonElement>('.row-actions button'))
        .find((button) => button.textContent?.trim() === 'Arhivează')!;
      archiveButton.click();
      http.expectNone({ method: 'POST', url: `${outcomeUrl}/21/archive` });
      archiveButton.click();
      http.expectOne({ method: 'POST', url: `${outcomeUrl}/21/archive` })
        .flush(null, { status: 204, statusText: 'No Content' });
      const emptyPage = http.expectOne(({ url }) => url === outcomeUrl);
      expect(emptyPage.request.params.get('page')).toBe('1');
      emptyPage.flush({ content: [], page: { ...lastPage, totalElements: 20, totalPages: 1 } });
      const previousPage = http.expectOne(({ url }) => url === outcomeUrl);
      expect(previousPage.request.params.get('page')).toBe('0');
      previousPage.flush({
        content: [{ ...outcome, id: 20, registryNumber: 20 }],
        page: { ...firstPage, totalElements: 20, totalPages: 1 },
      });
      fixture.detectChanges();
      expect(section.textContent).toContain('Pagina 1 / 1');

      const archiveToggle = section.querySelector<HTMLButtonElement>('[aria-pressed]')!;
      archiveToggle.click();
      const archivedPage = http.expectOne(({ url }) => url === outcomeUrl);
      expect(archivedPage.request.params.get('archived')).toBe('true');
      const singleRowPage = { ...firstPage, totalElements: 1, totalPages: 1 };
      archivedPage.flush({
        content: [{ ...outcome, archivedAt: '2026-03-01T10:00:00Z' }],
        page: singleRowPage,
      });
      fixture.detectChanges();
      const restoreButton = section.querySelector<HTMLButtonElement>('.row-actions button:first-child')!;
      expect(restoreButton.textContent).toContain('Restaurează');
      restoreButton.click();
      http.expectOne({ method: 'POST', url: `${outcomeUrl}/21/restore` })
        .flush(null, { status: 204, statusText: 'No Content' });
      http.expectOne(({ url }) => url === outcomeUrl).flush({
        content: [], page: { ...singleRowPage, totalElements: 0, totalPages: 0 },
      });
      fixture.detectChanges();
      expect(section.textContent).toContain('Arhiva este goală.');

      archiveToggle.click();
      http.expectOne(({ url }) => url === outcomeUrl)
        .flush({ content: [{ ...outcome, ocpiDecision: 'Admis' }], page: singleRowPage });
      fixture.detectChanges();
      const history = fixture.nativeElement.querySelector('[aria-labelledby="entry-history-title"]') as HTMLDialogElement;
      history.showModal = () => { history.open = true; };
      history.close = () => {
        history.open = false;
        history.dispatchEvent(new Event('close'));
      };
      section.querySelector<HTMLButtonElement>('.row-actions button:last-child')?.click();
      const historyUrl = `${outcomeUrl}/21/history`;
      http.expectOne(({ url }) => url === historyUrl).flush({
        content: [{ id: 8, savedAt: '2026-03-01T10:00:00Z', fields: { ocpiDecision: 'Respins' } }],
        page: singleRowPage,
      });
      fixture.detectChanges();
      expect(history.textContent).toContain('Respins');
      history.querySelector<HTMLButtonElement>('.primary-button')?.click();
      http.expectOne({ method: 'POST', url: `${historyUrl}/8/restore` })
        .flush(null, { status: 204, statusText: 'No Content' });
      http.expectOne(({ url }) => url === outcomeUrl)
        .flush({ content: [{ ...outcome, ocpiDecision: 'Respins' }], page: singleRowPage });
      fixture.detectChanges();
      expect(history.open).toBe(false);
      expect(section.textContent).toContain('Respins');
      http.verify();
    } finally {
      confirm.mockRestore();
    }
  });

  it('exports all pages of the selected table in display order', async () => {
    const fixture = TestBed.createComponent(App);
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:8080/api/stored-data';
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:csv');
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      fixture.detectChanges();
      for (const route of ['borderou', 'registry', 'work-outcomes']) {
        http.expectOne(({ url }) => url === `${api}/${route}`).flush({
          content: [],
          page: { number: 0, size: 20, totalElements: 0, totalPages: 0 },
        });
      }
      fixture.detectChanges();

      const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        '.table-actions button:last-child',
      );
      buttons[1].click();
      const first = http.expectOne(({ url }) => url === `${api}/registry`);
      expect(first.request.params.get('page')).toBe('0');
      first.flush({
        content: [{ id: 21, registryNumber: 21, entityName: 'Brașov; „Centru”', obligations: 'Text "citat"\nRând nou' }],
        page: { number: 0, size: 20, totalElements: 21, totalPages: 2 },
      });
      expect(download).not.toHaveBeenCalled();

      const last = http.expectOne(({ url }) => url === `${api}/registry`);
      expect(last.request.params.get('page')).toBe('1');
      last.flush({
        content: [{ id: 22, registryNumber: 22, entityName: '=1+1' }],
        page: { number: 1, size: 20, totalElements: 21, totalPages: 2 },
      });

      expect(download.mock.contexts[0]).toHaveProperty('download', 'registru-lucrari.csv');
      const blob = createUrl.mock.calls[0][0];
      const csv = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob as Blob);
      });
      expect(csv).toBe(
        '"ID lucrare";"Data înregistrării";"Entitate";"Obligații";"Prestator";"Contract";"Observații"\r\n' +
        '"21";"";"Brașov; „Centru”";"Text ""citat""\nRând nou";"";"";""\r\n' +
        '"22";"";"\'=1+1";"";"";"";""\r\n',
      );
      http.verify();
    } finally {
      download.mockRestore();
      revokeUrl.mockRestore();
      createUrl.mockRestore();
    }
  });
});
