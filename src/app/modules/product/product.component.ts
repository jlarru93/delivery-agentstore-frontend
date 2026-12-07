import { Component, OnDestroy, OnInit } from '@angular/core';
import { MessageService } from 'primeng/api';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { environment } from 'src/environments/environment';
import { DataSharedService } from '../service/data-shared.service';

@Component({
  selector: 'app-product-micro',
  templateUrl: './product.component.html',
  styleUrls: ['./product.component.scss'],
  providers: [MessageService]
})
export class ProductComponent implements OnInit, OnDestroy {

  url: SafeResourceUrl
  private currentUrl = ''
  private storeSub: Subscription

  constructor(
    public sanitizer: DomSanitizer,
    private readonly dataShared: DataSharedService
  ) { }

  ngOnInit(): void {
    // El micro de productos vive en otro dominio y guarda en caché las tiendas del último usuario que lo abrió
    // (por ejemplo, adminStore). Pasarle la tienda y la marca hace que limpie esa caché, como en adminStore y adminZone.
    this.sanitizarUrl(this.readStoreBean());
    this.storeSub = this.dataShared.storeBean$.subscribe(store => this.sanitizarUrl(store));
  }

  ngOnDestroy(): void {
    this.storeSub?.unsubscribe();
  }

  private readStoreBean(): any {
    try {
      return JSON.parse(localStorage.getItem('storeBean'));
    } catch {
      return null;
    }
  }

  sanitizarUrl(store: any) {
    const storeId = store?.id;
    const brandId = store?.brand?.id;
    if (!storeId || !brandId) return;
    const next = `${environment.microFront.product}product/?userPoolId=${environment.awsConfig.cognito.userPoolId}&userPoolWebClientId=${environment.userPoolWebClientId}&storeIdSelected=${storeId}&brandIdSelected=${brandId}`;
    // Misma tienda: no se reasigna, para no recargar el iframe.
    if (next === this.currentUrl) return;
    this.currentUrl = next;
    this.url = this.sanitizer.bypassSecurityTrustResourceUrl(next);
  }
}
