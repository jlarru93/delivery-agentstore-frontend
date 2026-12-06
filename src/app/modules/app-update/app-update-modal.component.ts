import { Component } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { AppUpdateService } from '../service/app-update.service';

@Component({
  selector: 'app-update-modal',
  templateUrl: './app-update-modal.component.html',
  styleUrls: ['./app-update-modal.component.scss']
})
export class AppUpdateModalComponent {
  readonly storeName = Capacitor.getPlatform() === 'ios' ? 'la App Store' : 'la Play Store';
  constructor(public updateService: AppUpdateService) {}
}
