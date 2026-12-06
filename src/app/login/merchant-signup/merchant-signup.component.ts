import { Component, ElementRef, ViewChild } from '@angular/core';
import { FormBuilder, Validators } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { MerchantSignupService } from './merchant-signup.service';

type SectionKey = 'business' | 'contact' | 'confirm';

/**
 * Registro de comercios DENTRO del POS (Apple guía 4: antes "Regístrate aquí" abría Safari).
 * Es el mismo formulario y el mismo endpoint público que piwi.pe/#/comercios/registro (proyecto de usuario):
 * 3 secciones que se desbloquean con "Continuar", y al enviar se muestra el número de solicitud aquí mismo.
 * Los términos y la privacidad se leen en una ventana dentro de la app.
 */
@Component({
  selector: 'app-merchant-signup',
  templateUrl: './merchant-signup.component.html',
  styleUrls: ['./merchant-signup.component.scss'],
  providers: [MessageService],
})
export class MerchantSignupComponent {
  @ViewChild('contactSection') contactSection!: ElementRef<HTMLElement>;
  @ViewChild('confirmSection') confirmSection!: ElementRef<HTMLElement>;

  readonly businessTypeOptions = [
    { value: 'restaurante', label: 'Restaurante', icon: 'pi pi-building' },
    { value: 'minimarket', label: 'Minimarket', icon: 'pi pi-shopping-cart' },
    { value: 'bodega', label: 'Bodega', icon: 'pi pi-box' },
    { value: 'farmacia', label: 'Farmacia', icon: 'pi pi-heart' },
    { value: 'otro', label: 'Otro tipo', icon: 'pi pi-ellipsis-h' },
  ];

  unlocked: Record<SectionKey, boolean> = { business: true, contact: false, confirm: false };
  submitting = false;
  /** Número de solicitud al terminar (null = todavía en el formulario). */
  requestId: string | null = null;

  /** Ventana con términos o privacidad (se carga la misma página publicada en piwi.pe). */
  legalTitle = '';
  legalUrl: SafeResourceUrl | null = null;
  showLegal = false;

  form = this.fb.group({
    business_type: ['', [Validators.required]],
    business_name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(200)]],
    business_ruc: ['', [Validators.pattern(/^\d{11}$/)]],
    business_address: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(500)]],
    business_district: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
    contact_name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(200)]],
    contact_role: [''],
    contact_email: ['', [Validators.required, Validators.email, Validators.maxLength(200)]],
    contact_phone: ['', [Validators.required, Validators.pattern(/^\d{9}$/)]],
    terms_accepted: [false, [Validators.requiredTrue]],
  });

  private readonly requiredBySection: Record<SectionKey, string[]> = {
    business: ['business_type', 'business_name', 'business_address', 'business_district'],
    contact: ['contact_name', 'contact_email', 'contact_phone'],
    confirm: ['terms_accepted'],
  };

  constructor(
    private readonly fb: FormBuilder,
    private readonly signupService: MerchantSignupService,
    private readonly router: Router,
    private readonly toast: MessageService,
    private readonly sanitizer: DomSanitizer,
  ) {}

  isSectionValid(section: SectionKey): boolean {
    return this.requiredBySection[section].every((field) => this.form.get(field)?.valid ?? false);
  }

  selectBusinessType(value: string): void {
    this.form.patchValue({ business_type: value });
  }

  continueFrom(section: SectionKey): void {
    if (!this.isSectionValid(section)) {
      this.requiredBySection[section].forEach((field) => this.form.get(field)?.markAsTouched());
      return;
    }
    if (section === 'business') {
      this.unlocked.contact = true;
      this.scrollAndFocus(this.contactSection, 'contact_name');
    } else if (section === 'contact') {
      this.unlocked.confirm = true;
      this.scrollAndFocus(this.confirmSection, null);
    }
  }

  private scrollAndFocus(section: ElementRef<HTMLElement>, focusFieldName: string | null): void {
    setTimeout(() => {
      section?.nativeElement?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (focusFieldName) {
        setTimeout(() => document.querySelector<HTMLInputElement>(`[formcontrolname="${focusFieldName}"]`)?.focus(), 350);
      }
    }, 50);
  }

  openLegal(kind: 'terms' | 'privacy', event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    const url = kind === 'terms'
      ? 'https://piwi.pe/assets/tyc/comercios/index.html'
      : 'https://piwi.pe/assets/politicas/privacidad/index.html';
    this.legalTitle = kind === 'terms' ? 'Términos y Condiciones para Comercios' : 'Política de Privacidad';
    this.legalUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
    this.showLegal = true;
  }

  submit(): void {
    if (this.form.invalid || this.submitting) {
      this.form.markAllAsTouched();
      return;
    }
    this.submitting = true;
    const v = this.form.getRawValue();
    this.signupService.signup({
      business_type: v.business_type!,
      business_name: v.business_name!.trim(),
      business_ruc: v.business_ruc?.trim() || null,
      business_address: v.business_address!.trim(),
      business_district: v.business_district!.trim(),
      contact_name: v.contact_name!.trim(),
      contact_role: v.contact_role?.trim() || null,
      contact_email: v.contact_email!.trim().toLowerCase(),
      contact_phone: v.contact_phone!.trim(),
      terms_accepted: true,
    }).subscribe({
      next: (data) => {
        this.submitting = false;
        this.requestId = data?.request_id ?? '';
        window.scrollTo({ top: 0 });
      },
      error: (err) => {
        this.submitting = false;
        this.toast.add({
          severity: 'error',
          summary: 'No se pudo enviar',
          detail: err?.error?.messages?.[0]?.message ?? 'No pudimos registrar tu solicitud. Inténtalo nuevamente en unos minutos.',
          life: 6000,
        });
      },
    });
  }

  backToLogin(): void {
    this.router.navigate(['/login']);
  }
}
