import {inject, Injectable} from '@angular/core';
import {environment} from "../../environments/environment";
import {HttpClient} from "@angular/common/http";
import {Chapter} from "../_models/chapter";
import {ChapterDetailPlus} from "../_models/chapter-detail-plus";

@Injectable({
  providedIn: 'root'
})
export class ChapterService {
  private httpClient = inject(HttpClient);


  baseUrl = environment.apiUrl;

  getChapterMetadata(chapterId: number) {
    return this.httpClient.get<Chapter>(this.baseUrl + 'chapter?chapterId=' + chapterId);
  }

  /**
   * @param moveFiles also move the chapter's files into the server's deleted folder
   */
  deleteChapter(chapterId: number, moveFiles = false) {
    return this.httpClient.delete<boolean>(this.baseUrl + `chapter?chapterId=${chapterId}&moveFiles=${moveFiles}`);
  }

  deleteMultipleChapters(seriesId: number, chapterIds: Array<number>, moveFiles = false) {
    return this.httpClient.post<boolean>(this.baseUrl + `chapter/delete-multiple?seriesId=${seriesId}&moveFiles=${moveFiles}`, {chapterIds});
  }

  updateChapter(chapter: Chapter) {
    return this.httpClient.post<Chapter>(this.baseUrl + 'chapter/update', chapter);
  }

  chapterDetailPlus(seriesId: number, chapterId: number) {
    return this.httpClient.get<ChapterDetailPlus>(this.baseUrl + `chapter/chapter-detail-plus?chapterId=${chapterId}&seriesId=${seriesId}`);
  }

}
