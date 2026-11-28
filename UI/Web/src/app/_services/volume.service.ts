import {inject, Injectable} from '@angular/core';
import {environment} from "../../environments/environment";
import {HttpClient} from "@angular/common/http";
import {Volume} from "../_models/volume";
import {UpdateVolumeRequest} from "../_models/update-volume-request";

@Injectable({
  providedIn: 'root'
})
export class VolumeService {
  private httpClient = inject(HttpClient);


  baseUrl = environment.apiUrl;

  getVolumeMetadata(volumeId: number) {
    return this.httpClient.get<Volume>(this.baseUrl + 'volume?volumeId=' + volumeId);
  }

  /**
   * @param moveFiles also move the volume's files into the server's deleted folder
   */
  deleteVolume(volumeId: number, moveFiles = false) {
    return this.httpClient.delete<boolean>(this.baseUrl + `volume?volumeId=${volumeId}&moveFiles=${moveFiles}`);
  }

  deleteMultipleVolumes(volumeIds: number[], moveFiles = false) {
    return this.httpClient.post<boolean>(this.baseUrl + `volume/multiple?moveFiles=${moveFiles}`, volumeIds)
  }

  updateVolume(volume: UpdateVolumeRequest) {
    return this.httpClient.post<Volume>(this.baseUrl + 'volume/update', volume);
  }

}
