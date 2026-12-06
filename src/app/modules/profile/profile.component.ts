import { Component, OnInit } from '@angular/core';
import { MessageService } from 'primeng/api';
import { AuthService } from 'src/app/utils/auth.service';
import { firstValueFrom } from 'rxjs';
import { SupportService } from '../support/support.service';

interface ProfileBean {
  name: string;
  email: string;
  phoneNumber: string;
  sub: string;
}

@Component({
  selector: 'app-profile',
  templateUrl: './profile.component.html',
  styleUrls: ['./profile.component.scss'],
  providers: [MessageService]
})
export class ProfileComponent implements OnInit {

  loading: boolean = true;
  profile: ProfileBean = { name: '-', email: '-', phoneNumber: '-', sub: '-' };

  // Eliminar cuenta (Apple 5.1.1(v)): se pide y se confirma aquí mismo, sin mandar a otra app ni a la web.
  showDeleteDialog: boolean = false;
  requestingDeletion = false;
  deleteConfirmText = '';
  deleteReason = '';
  deletionCode: string | null = null;

  constructor(
    private auth: AuthService,
    private messageService: MessageService,
    private support: SupportService
  ) { }

  ngOnInit(): void {
    this.loadProfile();
  }

  loadProfile(): void {
    this.loading = true;
    this.auth.getUserDetails()
      .then((attributes: { Name: string, Value: string }[]) => {
        this.profile = {
          name: this.findAttr(attributes, 'name'),
          email: this.findAttr(attributes, 'email'),
          phoneNumber: this.findAttr(attributes, 'phone_number'),
          sub: this.findAttr(attributes, 'sub')
        };
        this.loading = false;
      })
      .catch(() => {
        this.messageService.add({
          severity: 'error',
          summary: 'Error',
          detail: 'No se pudo cargar la información del perfil'
        });
        this.loading = false;
      });
  }

  private findAttr(attributes: { Name: string, Value: string }[], name: string): string {
    const found = attributes?.find(a => a.Name === name);
    return found?.Value ?? '-';
  }

  openDeleteDialog(): void {
    this.deleteConfirmText = '';
    this.deleteReason = '';
    this.deletionCode = null;
    this.showDeleteDialog = true;
  }

  closeDeleteDialog(): void {
    if (this.requestingDeletion) return;
    this.showDeleteDialog = false;
  }

  /** El botón final se habilita solo al escribir ELIMINAR (evita borrados por accidente). */
  get canConfirmDelete(): boolean {
    return this.deleteConfirmText.trim().toUpperCase() === 'ELIMINAR';
  }

  /**
   * Registra la solicitud como incidencia de la Mesa de ayuda (categoría APP_DATOS "Cambio de datos o borrar cuenta"),
   * ligada al local: el callCenter la recibe y el dueño la ve en Piwi Negocios. Máximo 10 días hábiles (Ley N° 29733).
   */
  async requestAccountDeletion(): Promise<void> {
    if (!this.canConfirmDelete || this.requestingDeletion) return;
    this.requestingDeletion = true;
    try {
      const stores = await firstValueFrom(this.support.stores());
      const storeId = stores?.data?.[0]?.id;
      const reason = this.deleteReason.trim();
      const body = [
        'Un usuario del POS solicitó ELIMINAR SU CUENTA desde la app.',
        `Nombre: ${this.profile.name}`,
        `Correo: ${this.profile.email}`,
        `Teléfono: ${this.profile.phoneNumber}`,
        `Usuario (sub): ${this.profile.sub}`,
        `Motivo: ${reason || '(no indicó)'}`,
        '',
        'Plazo: máximo 10 días hábiles (Ley N° 29733). Borrar la cuenta y sus datos personales y avisar al dueño del local.'
      ].join('\n');
      const resp = await firstValueFrom(this.support.create({
        storeId: Number(storeId),
        categoryCode: 'APP_DATOS',
        title: 'Eliminar mi cuenta del POS',
        body,
        files: []
      }));
      this.deletionCode = resp?.data?.code ?? '';
    } catch (error: any) {
      this.messageService.add({
        severity: 'error',
        summary: 'No se pudo enviar',
        detail: error?.error?.messages?.[0]?.message ?? 'Revisa tu conexión e inténtalo de nuevo.',
        life: 5000
      });
    } finally {
      this.requestingDeletion = false;
    }
  }
}
