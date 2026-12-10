import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnInit, viewChild, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { EMPTY, Observable, expand, finalize, of, reduce, switchMap } from 'rxjs';
import {
  BorderouEntry,
  DocumentRequest,
  DocumentType,
  EntryRevision,
  PageResponse,
  PartyType,
  RegistryEntry,
  StoredTable,
  TopconApiService,
  WorkOutcomeRegistryEntry,
} from './topcon-api.service';

interface DocumentOption {
  value: DocumentType;
  label: string;
}

interface EntryField {
  key: string;
  label: string;
  maxLength?: number;
  date?: boolean;
}

type StoredEntry = BorderouEntry | RegistryEntry | WorkOutcomeRegistryEntry;

interface EntryEdit {
  table: StoredTable;
  id: number;
  reference: string;
  fields: EntryField[];
  year?: number;
  archived?: boolean;
}

@Component({
  imports: [CommonModule, ReactiveFormsModule],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements OnInit {
  private readonly fb = inject(FormBuilder);

  readonly pageSize = 20;
  readonly partyTypes: { value: PartyType; label: string }[] = [
    { value: 'LEGAL_ENTITY', label: 'Persoană juridică' },
    { value: 'INDIVIDUAL', label: 'Persoană fizică' },
  ];

  readonly legalDocuments: DocumentOption[] = [
    { value: 'CERERE_RECEPTIE_PJ', label: 'Cerere de recepție' },
    { value: 'DECLARATIE_O600_PJ', label: 'Declarație O600' },
    { value: 'CONTRACT_EXECUTIE_PJ', label: 'Contract de execuție' },
  ];

  readonly individualDocuments: DocumentOption[] = [
    { value: 'CERERE_RECEPTIE_PF', label: 'Cerere de recepție' },
    { value: 'DECLARATIE_O600_PF', label: 'Declarație O600' },
    { value: 'CONTRACT_EXECUTIE_PF', label: 'Contract de execuție' },
  ];

  readonly borderouColumns: { key: keyof BorderouEntry; label: string }[] = [
    { key: 'borderouReference', label: 'ID borderou' },
    { key: 'createdDate', label: 'Data creării' },
    { key: 'entityName', label: 'Entitate' },
    { key: 'obligation', label: 'Obligație' },
    { key: 'documentInfo', label: 'Document' },
    { key: 'paymentInfo', label: 'Plată' },
  ];

  readonly registryColumns: { key: keyof RegistryEntry; label: string }[] = [
    { key: 'registryNumber', label: 'ID lucrare' },
    { key: 'registrationDate', label: 'Data înregistrării' },
    { key: 'entityName', label: 'Entitate' },
    { key: 'obligations', label: 'Obligații' },
    { key: 'providerInfo', label: 'Prestator' },
    { key: 'contractInfo', label: 'Contract' },
    { key: 'observations', label: 'Observații' },
  ];

  readonly workOutcomeColumns: { key: keyof WorkOutcomeRegistryEntry; label: string }[] = [
    { key: 'registryNumber', label: 'ID lucrare' },
    { key: 'registryYear', label: 'An registru' },
    { key: 'workDecision', label: 'Decizia asupra lucrării' },
    { key: 'ocpiRegistration', label: 'Nr. înregistrare OCPI/ANCPI' },
    { key: 'obligations', label: 'Tipul lucrării' },
    { key: 'contractInfo', label: 'Contract de servicii' },
    { key: 'ocpiDecision', label: 'Decizia OCPI/ANCPI' },
    { key: 'observations', label: 'Observații' },
  ];

  readonly entryDialog = viewChild.required<ElementRef<HTMLDialogElement>>('entryDialog');
  readonly entryEdit = signal<EntryEdit | null>(null);
  readonly historyDialog = viewChild.required<ElementRef<HTMLDialogElement>>('historyDialog');
  readonly historyEntry = signal<EntryEdit | null>(null);
  readonly historyPage = signal<PageResponse<EntryRevision> | null>(null);
  readonly selectedRevision = signal<EntryRevision | null>(null);
  readonly loadingHistory = signal(false);
  readonly historyError = signal('');
  readonly archivedTables = signal<Partial<Record<StoredTable, boolean>>>({});
  readonly entryForm = this.fb.nonNullable.record<string>({});
  readonly savingEntry = signal(false);
  readonly entryError = signal('');
  readonly entryStatus = signal('');

  private readonly entryFields: Record<StoredTable, EntryField[]> = {
    borderou: [
      { key: 'createdDate', label: 'Data creării', date: true },
      { key: 'entityName', label: 'Entitate', maxLength: 255 },
      { key: 'obligation', label: 'Obligație', maxLength: 4000 },
      { key: 'documentInfo', label: 'Document', maxLength: 255 },
      { key: 'paymentInfo', label: 'Plată', maxLength: 255 },
    ],
    registry: [
      { key: 'registrationDate', label: 'Data înregistrării', date: true },
      { key: 'entityName', label: 'Entitate', maxLength: 255 },
      { key: 'obligations', label: 'Obligații', maxLength: 4000 },
      { key: 'providerInfo', label: 'Prestator', maxLength: 1000 },
      { key: 'contractInfo', label: 'Contract', maxLength: 1000 },
      { key: 'cadastralBookInfo', label: 'Carte funciară', maxLength: 255 },
      { key: 'invoiceInfo', label: 'Factură', maxLength: 255 },
      { key: 'observations', label: 'Observații', maxLength: 255 },
    ],
    'work-outcomes': [
      { key: 'registrationDate', label: 'Data înregistrării', date: true },
      { key: 'workDecision', label: 'Decizia asupra lucrării', maxLength: 255 },
      { key: 'ocpiRegistration', label: 'Nr. înregistrare OCPI/ANCPI', maxLength: 255 },
      { key: 'obligations', label: 'Tipul lucrării', maxLength: 4000 },
      { key: 'contractInfo', label: 'Contract de servicii', maxLength: 1000 },
      { key: 'ocpiDecision', label: 'Decizia OCPI/ANCPI', maxLength: 255 },
      { key: 'observations', label: 'Observații', maxLength: 255 },
    ],
  };

  readonly form = this.fb.nonNullable.group({
    partyType: this.fb.nonNullable.control<PartyType>('LEGAL_ENTITY'),
    individualName: [''],
    individualAddress: [''],
    companyName: [''],
    companyAddress: [''],
    cif: [''],
    cnp: [''],
    series: [''],
    number: [''],
    representativeSeries: [''],
    representativeNumber: [''],
    customerEliberationEntity: [''],
    phoneNumber: [''],
    email: ['', Validators.email],
    contractNumber: [''],
    contractDate: [''],
    companyFoundedOn: [''],
    birouCadastral: [''],
    uat: [''],
    localitate: [''],
    strada: [''],
    numar: [''],
    bloc: [''],
    scara: [''],
    etaj: [''],
    ap: [''],
    cfNrCad: [''],
    actJuridic: [''],
    documentRecipient: [''],
    executionPrice: [''],
    executionDays: [''],
    advancePaymentProcentage: [''],
    fullPaymentDays: [''],
    obligations: ['', Validators.required],
    measurmentDate: [''],
    adresaProprietarImobil: [''],
    cadastralProprietarImobil: [''],
    cfProprietarImobil: [''],
    suprafataImobil: [''],
    idLitigiu: [''],
    instanta: [''],
    nrDosarLitigiu: [''],
    obiectLitigiu: [''],
  });

  readonly selectedDocuments = signal<Set<DocumentType>>(new Set(this.legalDocuments.map(({ value }) => value)));
  readonly generating = signal(false);
  readonly loadingBorderou = signal(false);
  readonly loadingRegistry = signal(false);
  readonly loadingWorkOutcomes = signal(false);
  readonly exportingTable = signal<string | null>(null);
  readonly statusMessage = signal('');
  readonly errorMessage = signal('');
  readonly generatedFilePath = signal<string | null>(null);
  readonly borderouPage = signal<PageResponse<BorderouEntry> | null>(null);
  readonly registryPage = signal<PageResponse<RegistryEntry> | null>(null);
  readonly workOutcomesPage = signal<PageResponse<WorkOutcomeRegistryEntry> | null>(null);

  readonly partyType = toSignal(this.form.controls.partyType.valueChanges, {
    initialValue: this.form.controls.partyType.value,
  });
  readonly isIndividual = computed(() => this.partyType() === 'INDIVIDUAL');
  readonly documentOptions = computed(() =>
    this.isIndividual() ? this.individualDocuments : this.legalDocuments,
  );
  readonly showReception = computed(() =>
    this.isDocumentSelected('CERERE_RECEPTIE_PF') || this.isDocumentSelected('CERERE_RECEPTIE_PJ'),
  );
  readonly showDeclaration = computed(() =>
    this.isDocumentSelected('DECLARATIE_O600_PF') || this.isDocumentSelected('DECLARATIE_O600_PJ'),
  );
  readonly showContract = computed(() =>
    this.isDocumentSelected('CONTRACT_EXECUTIE_PF') || this.isDocumentSelected('CONTRACT_EXECUTIE_PJ'),
  );

  constructor(private readonly api: TopconApiService) {}

  ngOnInit(): void {
    this.form.controls.partyType.valueChanges.subscribe((partyType) => {
      const documents = partyType === 'LEGAL_ENTITY' ? this.legalDocuments : this.individualDocuments;
      this.selectedDocuments.set(new Set(documents.map(({ value }) => value)));
    });

    this.loadBorderou(0);
    this.loadRegistry();
    this.loadWorkOutcomes();
  }

  isDocumentSelected(documentType: DocumentType): boolean {
    return this.selectedDocuments().has(documentType);
  }

  toggleDocument(documentType: DocumentType, checked: boolean): void {
    const selected = new Set(this.selectedDocuments());
    if (checked) {
      selected.add(documentType);
    } else {
      selected.delete(documentType);
    }
    this.selectedDocuments.set(selected);
  }

  generate(): void {
    this.errorMessage.set('');
    this.statusMessage.set('');
    this.generatedFilePath.set(null);

    const request = this.buildRequest();
    if (!request.fields['${entity_name}'] || !request.additionalFields_contractExecutie['${obligations}']
        || request.documentTypeSet.length === 0
        || (this.showReception() && this.form.controls.email.invalid)) {
      this.form.markAllAsTouched();
      this.errorMessage.set('Completează numele sau denumirea, descrierea lucrării și selectează cel puțin un document. Verifică și adresa de e-mail dacă ai completat-o.');
      return;
    }

    this.generating.set(true);
    this.api.generateDocuments(request).pipe(finalize(() => this.generating.set(false))).subscribe({
      next: (response) => {
        const generatedZip = this.api.toGeneratedZip(response);
        this.downloadFile(generatedZip.blob, generatedZip.filename);
        this.generatedFilePath.set(generatedZip.savedPath);
        this.statusMessage.set(`Arhiva ${generatedZip.filename} a fost descărcată.`);
        this.loadBorderou(this.borderouPage()?.number ?? 0);
        this.loadRegistry();
        this.loadWorkOutcomes();
      },
      error: () => {
        this.errorMessage.set('Documentele nu au putut fi generate. Verifică dacă serverul rulează la localhost:8080.');
      },
    });
  }

  loadBorderou(page: number): void {
    if (this.loadingBorderou()) {
      return;
    }
    const archived = this.archivedTables()['borderou'] === true;
    this.loadingBorderou.set(true);
    this.loadExistingPage((number) => this.api.getBorderou(number, this.pageSize, archived), page).pipe(
      finalize(() => this.loadingBorderou.set(false)),
    ).subscribe({
      next: (response) => this.borderouPage.set(response),
      error: () => this.errorMessage.set('Datele din borderou nu au putut fi încărcate de la localhost:8080.'),
    });
  }

  loadRegistry(page: number | 'last' = 'last'): void {
    if (this.loadingRegistry()) {
      return;
    }
    const archived = this.archivedTables()['registry'] === true;
    this.loadingRegistry.set(true);
    const request = page === 'last'
      ? this.api.getRegistry(page, this.pageSize, archived)
      : this.loadExistingPage((number) => this.api.getRegistry(number, this.pageSize, archived), page);
    request.pipe(
      finalize(() => this.loadingRegistry.set(false)),
    ).subscribe({
      next: (response) => this.registryPage.set(response),
      error: () => this.errorMessage.set('Datele din registru nu au putut fi încărcate de la localhost:8080.'),
    });
  }

  loadWorkOutcomes(page: number | 'last' = 'last'): void {
    if (this.loadingWorkOutcomes()) {
      return;
    }
    const archived = this.archivedTables()['work-outcomes'] === true;
    this.loadingWorkOutcomes.set(true);
    const request = page === 'last'
      ? this.api.getWorkOutcomes(page, this.pageSize, archived)
      : this.loadExistingPage((number) => this.api.getWorkOutcomes(number, this.pageSize, archived), page);
    request.pipe(
      finalize(() => this.loadingWorkOutcomes.set(false)),
    ).subscribe({
      next: (response) => this.workOutcomesPage.set(response),
      error: () => this.errorMessage.set('Registrul lucrărilor realizate și respinse nu a putut fi încărcat.'),
    });
  }

  editEntry(table: StoredTable, row: StoredEntry): void {
    this.clearEntryMessages();
    for (const key of Object.keys(this.entryForm.controls)) {
      this.entryForm.removeControl(key);
    }
    const fields = this.entryFields[table];
    const values: Record<string, string | number | null> = { ...row };
    for (const field of fields) {
      this.entryForm.addControl(field.key, this.fb.nonNullable.control(String(values[field.key] ?? '')));
    }
    this.entryEdit.set({
      table,
      id: row.id,
      fields,
      reference: this.entryReference(row),
      year: 'registryYear' in row ? row.registryYear : undefined,
    });
    this.entryDialog().nativeElement.showModal();
  }

  saveEntry(): void {
    const edit = this.entryEdit();
    if (!edit || this.savingEntry()) {
      return;
    }
    const fields = this.entryForm.getRawValue();
    if (edit.year && fields['registrationDate'] && !fields['registrationDate'].startsWith(`${edit.year}-`)) {
      this.entryError.set(`Data înregistrării trebuie să fie din anul ${edit.year}.`);
      return;
    }
    const payload = Object.fromEntries(edit.fields.map(({ key, date }) => [
      key, date && !fields[key] ? null : fields[key],
    ]));
    this.mutateEntry(edit.table, this.api.updateEntry(edit.table, edit.id, payload),
      'Înregistrarea a fost salvată.', () => this.closeEntryEditor());
  }

  toggleArchive(table: StoredTable): void {
    this.clearEntryMessages();
    this.archivedTables.update((tables) => ({ ...tables, [table]: !tables[table] }));
    switch (table) {
      case 'borderou': this.borderouPage.set(null); break;
      case 'registry': this.registryPage.set(null); break;
      case 'work-outcomes': this.workOutcomesPage.set(null); break;
    }
    this.reloadEntryTable(table);
  }

  archiveEntry(table: StoredTable, row: StoredEntry): void {
    if (window.confirm(`Arhivezi înregistrarea ${this.entryReference(row)}?`)) {
      this.mutateEntry(table, this.api.archiveEntry(table, row.id), 'Înregistrarea a fost arhivată.');
    }
  }

  restoreEntry(table: StoredTable, row: StoredEntry): void {
    this.mutateEntry(table, this.api.restoreEntry(table, row.id), 'Înregistrarea a fost restaurată.');
  }

  openHistory(table: StoredTable, row: StoredEntry): void {
    this.clearEntryMessages();
    this.historyPage.set(null);
    this.selectedRevision.set(null);
    this.historyEntry.set({
      table,
      id: row.id,
      reference: this.entryReference(row),
      fields: this.entryFields[table],
      archived: !!row.archivedAt,
    });
    this.historyDialog().nativeElement.showModal();
    this.loadHistory(0);
  }

  loadHistory(page: number): void {
    const entry = this.historyEntry();
    if (!entry || this.loadingHistory()) {
      return;
    }
    this.loadingHistory.set(true);
    this.historyError.set('');
    this.api.getEntryHistory(entry.table, entry.id, page).pipe(
      finalize(() => this.loadingHistory.set(false)),
    ).subscribe({
      next: (response) => {
        this.historyPage.set(response);
        this.selectedRevision.set(response.content[0] ?? null);
      },
      error: () => this.historyError.set('Istoricul nu a putut fi încărcat.'),
    });
  }

  closeHistory(): void {
    this.historyDialog().nativeElement.close();
  }

  restoreRevision(): void {
    const entry = this.historyEntry();
    const revision = this.selectedRevision();
    if (!entry || !revision || entry.archived || this.savingEntry()) {
      return;
    }
    if (window.confirm('Revii la versiunea selectată? Valorile actuale vor rămâne în istoric.')) {
      this.mutateEntry(entry.table, this.api.restoreRevision(entry.table, entry.id, revision.id),
        'Versiunea a fost restaurată.', () => this.closeHistory());
    }
  }

  closeEntryEditor(): void {
    this.entryDialog().nativeElement.close();
  }

  cancelEntryEditor(event: Event, loading = false): void {
    if (this.savingEntry() || loading) {
      event.preventDefault();
    }
  }

  private entryReference(row: StoredEntry): string {
    if ('borderouReference' in row) {
      return String(row.borderouReference ?? row.entryNumber ?? row.id);
    }
    return 'registryYear' in row
      ? `${row.registryNumber}/${row.registryYear}`
      : String(row.registryNumber ?? row.id);
  }

  private clearEntryMessages(): void {
    this.entryError.set('');
    this.entryStatus.set('');
  }

  private mutateEntry(table: StoredTable, request: Observable<void>, message: string, onSuccess?: () => void): void {
    this.clearEntryMessages();
    this.savingEntry.set(true);
    request.pipe(finalize(() => this.savingEntry.set(false))).subscribe({
      next: () => {
        onSuccess?.();
        this.entryStatus.set(message);
        this.reloadEntryTable(table);
      },
      error: (error) => this.entryError.set(error.status === 404
        ? 'Înregistrarea sau versiunea nu mai există. Reîncarcă tabelul.'
        : error.status === 409
          ? 'Înregistrarea este arhivată. Restaureaz-o înainte de editare.'
          : 'Modificarea nu a putut fi salvată.'),
    });
  }

  private reloadEntryTable(table: StoredTable): void {
    switch (table) {
      case 'borderou':
        this.loadBorderou(this.borderouPage()?.number ?? 0);
        break;
      case 'registry':
        this.loadRegistry(this.registryPage()?.number ?? 0);
        break;
      case 'work-outcomes':
        this.loadWorkOutcomes(this.workOutcomesPage()?.number ?? 0);
        break;
    }
  }

  private loadExistingPage<T>(fetchPage: (page: number) => Observable<PageResponse<T>>, page: number): Observable<PageResponse<T>> {
    return fetchPage(page).pipe(switchMap((response) =>
      page > 0 && page >= response.totalPages
        ? this.loadExistingPage(fetchPage, Math.max(0, response.totalPages - 1))
        : of(response),
    ));
  }

  getCellValue<T extends object>(row: T, key: keyof T): string {
    const value = row[key];
    return value === null || value === undefined || value === '' ? '-' : String(value);
  }

  exportBorderou(): void {
    this.exportTable('borderou', this.borderouColumns, (page) => this.api.getBorderou(page, this.pageSize, this.archivedTables()['borderou']));
  }

  exportRegistry(): void {
    this.exportTable('registru-lucrari', this.registryColumns, (page) => this.api.getRegistry(page, this.pageSize, this.archivedTables()['registry']));
  }

  exportWorkOutcomes(): void {
    this.exportTable('lucrari-realizate-si-respinse', this.workOutcomeColumns, (page) =>
      this.api.getWorkOutcomes(page, this.pageSize, this.archivedTables()['work-outcomes']),
    );
  }

  private exportTable<T extends object>(
    name: string,
    columns: readonly { key: keyof T; label: string }[],
    fetchPage: (page: number) => Observable<PageResponse<T>>,
  ): void {
    if (this.exportingTable()) {
      return;
    }

    this.exportingTable.set(name);
    this.errorMessage.set('');
    const header = columns.map(({ label }) => this.csvCell(label)).join(';');

    fetchPage(0).pipe(
      expand((page) => page.last ? EMPTY : fetchPage(page.number + 1), 1),
      reduce((lines, page) => {
        for (const row of page.content) {
          lines.push(columns.map(({ key }) => this.csvCell(row[key])).join(';'));
        }
        return lines;
      }, [header]),
      finalize(() => this.exportingTable.set(null)),
    ).subscribe({
      next: (lines) => this.downloadFile(
        new Blob(['\uFEFF', lines.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' }),
        `${name}.csv`,
      ),
      error: () => this.errorMessage.set('Exportul CSV a eșuat. Încearcă din nou.'),
    });
  }

  private csvCell(value: unknown): string {
    const text = value == null ? '' : String(value);
    // Keep text from being interpreted as a spreadsheet formula.
    const safeText = typeof value === 'string' && /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(text)
      ? `'${text}`
      : text;
    return `"${safeText.replaceAll('"', '""')}"`;
  }

  private buildRequest(): DocumentRequest {
    const value = this.form.getRawValue();
    const individual = value.partyType === 'INDIVIDUAL';
    const name = (individual ? value.individualName : value.companyName).trim();
    const address = individual ? value.individualAddress : value.companyAddress;
    const fields: Record<string, string> = {
      '${entity_name}': name,
      '${entity_address}': address,
      '${contract_number}': value.contractNumber,
      '${contract_date}': value.contractDate,
      '${birou_cadastral}': value.birouCadastral,
    };

    if (individual) {
      fields['${cnp}'] = value.cnp;
      fields['${serie_buletin}'] = value.series;
      fields['${nr_buletin}'] = value.number;
      fields['${phone}'] = value.phoneNumber;
    } else {
      fields['${cif}'] = value.cif;
    }

    return {
      partyType: value.partyType,
      documentTypeSet: [...this.selectedDocuments()],
      fields,
      additionalFields_cerereReceptie: {
        '${UAT}': value.uat,
        '${email}': value.email,
        ...(!individual ? { '${phone_number}': value.phoneNumber } : {}),
        '${localitate}': value.localitate,
        '${strada}': value.strada,
        '${numar}': value.numar,
        '${bloc}': value.bloc,
        '${scara}': value.scara,
        '${etaj}': value.etaj,
        '${ap}': value.ap,
        '${cf_nr_cad}': value.cfNrCad,
        '${act_juridic}': value.actJuridic,
        '${nume_firma_unde_raman_documentele}': value.documentRecipient,
      },
      additionalFields_declaratieU2: {
        ...(!individual ? { '${series}': value.representativeSeries, '${number}': value.representativeNumber } : {}),
        '${measurment_date}': value.measurmentDate,
        '${adresa_proprietar_imobil}': value.adresaProprietarImobil,
        '${cadastral_proprietar_imobil}': value.cadastralProprietarImobil,
        '${cf_proprietar_imobil}': value.cfProprietarImobil,
        '${suprafata_imobil}': value.suprafataImobil,
        '${id_litigiu}': value.idLitigiu,
        '${instanta}': value.instanta,
        '${nr_dosar_litigiu}': value.nrDosarLitigiu,
        '${obiect_litigiu}': value.obiectLitigiu,
      },
      additionalFields_contractExecutie: {
        ...(individual ? { '${eliberation_entity}': value.customerEliberationEntity } : {
          '${cui}': value.cif,
          '${entity_adress}': address,
          '${data_infintare}': value.companyFoundedOn,
        }),
        '${nr_contract}': value.contractNumber,
        '${execution_price}': value.executionPrice,
        '${execution_days}': value.executionDays,
        '${advance_payment_procentage}': value.advancePaymentProcentage,
        '${full_payment_days}': value.fullPaymentDays,
        '${obligations}': value.obligations.trim(),
      },
    };
  }

  private downloadFile(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}
