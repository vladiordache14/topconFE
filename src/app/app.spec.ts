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
