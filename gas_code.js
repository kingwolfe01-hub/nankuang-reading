// =========================================================
// 南光國小英語朗讀校內初試｜Google Apps Script 後端（學生上傳 + 教師評分後台）
// =========================================================

// 指定接收錄音的 Google Drive 資料夾 ID
const ROOT_FOLDER_ID = '1CUR0lhNmuc1NsZX2YXfBzGGjU7ELWeDs';

// 教師評分後台通行碼
const TEACHER_PASSCODE = '7777';

// 繳交與評分紀錄試算表名稱
const SHEET_FILE_NAME = '📋 南光國小英語朗讀_學生繳交紀錄總表';

// 標準欄位標題（共 18 欄）
const SHEET_HEADERS = [
  '上傳時間',          // 1 (A)
  '班級',              // 2 (B)
  '座號',              // 3 (C)
  '姓名',              // 4 (D)
  '故事篇名',          // 5 (E)
  '錄音幕次',          // 6 (F)
  '檔案名稱',          // 7 (G)
  '雲端試聽連結',      // 8 (H)
  '檔案ID',            // 9 (I)
  '發音與咬字(40)',    // 10 (J)
  '語調與聲情(30)',    // 11 (K)
  '流暢度與節奏(30)',  // 12 (L)
  '總分(100)',         // 13 (M)
  '初試結果',          // 14 (N)
  '比賽亮點',          // 15 (O)
  '備賽加強建議',      // 16 (P)
  '老師評語',          // 17 (Q)
  '評分時間'           // 18 (R)
];

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents || '{}');
    const action = data.action || 'uploadAudio';

    // 1. 學生端：上傳錄音（與原版前端完全相容）
    if (action === 'uploadAudio') {
      return handleUploadAudio(data);
    }

    // 以下為教師後台專屬操作，皆須驗證通行碼
    if (String(data.passcode || '').trim() !== TEACHER_PASSCODE) {
      return createJsonResponse({
        status: 'error',
        code: 'AUTH_FAILED',
        message: '教師通行碼錯誤，請重新輸入！'
      });
    }

    // 2. 教師端：讀取所有學生錄音與評分列表
    if (action === 'getRecords') {
      return handleGetRecords();
    }

    // 3. 教師端：讀取指定音檔（轉 Base64 供網頁內嵌播放，免登入且相容 Safari/Chrome）
    if (action === 'getAudio') {
      return handleGetAudio(data.fileId);
    }

    // 4. 教師端：儲存單筆學生評分與評點
    if (action === 'saveScore') {
      return handleSaveScore(data);
    }

    return createJsonResponse({ status: 'error', message: '未知的操作類型：' + action });

  } catch (err) {
    return createJsonResponse({
      status: 'error',
      message: '伺服器錯誤：' + err.toString()
    });
  }
}

// =========================================================
// 功能 1：學生上傳錄音
// =========================================================
function handleUploadAudio(data) {
  const studentClass = (data.studentClass || '未填班級').trim();
  const studentSeat  = String(data.studentSeat || '00').trim().padStart(2, '0');
  const studentName  = (data.studentName || '未填姓名').trim();
  const storyTitle   = (data.storyTitle || '未分類故事').trim();
  const sceneLabel   = (data.sceneLabel || '第1幕').trim();
  const mimeType     = data.mimeType || 'audio/webm';
  const base64Data   = data.audioBase64;

  if (!base64Data) {
    return createJsonResponse({ status: 'error', message: '未收到音檔資料' });
  }

  const rootFolder = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const classFolder = getOrCreateSubFolder(rootFolder, studentClass);

  let ext = 'webm';
  if (mimeType.includes('mp4') || mimeType.includes('m4a') || mimeType.includes('aac')) {
    ext = 'm4a';
  } else if (mimeType.includes('ogg')) {
    ext = 'ogg';
  } else if (mimeType.includes('wav')) {
    ext = 'wav';
  }

  const timeStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'MMdd_HHmmss');
  const safeStory = storyTitle.replace(/[\\/:*?"<>|]/g, '').substring(0, 20);
  const fileName = `${studentClass}_${studentSeat}_${studentName}_${safeStory}_${sceneLabel}_${timeStr}.${ext}`;

  const decodedBytes = Utilities.base64Decode(base64Data);
  const blob = Utilities.newBlob(decodedBytes, mimeType, fileName);
  const savedFile = classFolder.createFile(blob);

  const sheet = getOrCreateRecordSheet(rootFolder);
  sheet.appendRow([
    Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss'),
    studentClass,
    studentSeat,
    studentName,
    storyTitle,
    sceneLabel,
    fileName,
    savedFile.getUrl(),
    savedFile.getId(),
    '', '', '', '', '', '', '', '', ''
  ]);

  return createJsonResponse({
    status: 'success',
    message: '錄音上傳成功！',
    fileName: fileName
  });
}

// =========================================================
// 功能 2：教師端取得所有繳交紀錄
// =========================================================
function handleGetRecords() {
  const rootFolder = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const sheet = getOrCreateRecordSheet(rootFolder);
  const lastRow = sheet.getLastRow();

  if (lastRow <= 1) {
    return createJsonResponse({ status: 'success', records: [] });
  }

  const numCols = SHEET_HEADERS.length;
  const values = sheet.getRange(2, 1, lastRow - 1, numCols).getDisplayValues();
  const records = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    if (!row[1] && !row[3] && !row[6]) continue; // 略過完全空白列

    let fileId = (row[8] || '').trim();
    const fileUrl = (row[7] || '').trim();
    if (!fileId && fileUrl) {
      const m = fileUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) || fileUrl.match(/id=([a-zA-Z0-9_-]+)/);
      if (m) fileId = m[1];
    }

    records.push({
      rowIndex: i + 2,
      time: row[0] || '',
      studentClass: row[1] || '',
      studentSeat: row[2] || '',
      studentName: row[3] || '',
      storyTitle: row[4] || '',
      sceneLabel: row[5] || '',
      fileName: row[6] || '',
      fileUrl: fileUrl,
      fileId: fileId,
      scorePronunciation: row[9] !== '' ? Number(row[9]) : '',
      scoreIntonation: row[10] !== '' ? Number(row[10]) : '',
      scoreFluency: row[11] !== '' ? Number(row[11]) : '',
      totalScore: row[12] !== '' ? Number(row[12]) : '',
      advancement: row[13] || '',
      highlights: row[14] || '',
      suggestions: row[15] || '',
      comment: row[16] || '',
      gradedTime: row[17] || ''
    });
  }

  return createJsonResponse({
    status: 'success',
    records: records
  });
}

// =========================================================
// 功能 3：教師端取得錄音檔 Base64 串流
// =========================================================
function handleGetAudio(fileId) {
  if (!fileId) {
    return createJsonResponse({ status: 'error', message: '缺少檔案 ID' });
  }

  const file = DriveApp.getFileById(fileId);
  const blob = file.getBlob();
  const bytes = blob.getBytes();
  const base64 = Utilities.base64Encode(bytes);
  let mimeType = blob.getContentType() || 'audio/webm';

  // 修正部分瀏覽器存成 application/octet-stream 導致無法播放的問題
  const nameLower = file.getName().toLowerCase();
  if (mimeType === 'application/octet-stream' || !mimeType.startsWith('audio/')) {
    if (nameLower.endsWith('.m4a') || nameLower.endsWith('.mp4')) {
      mimeType = 'audio/mp4';
    } else if (nameLower.endsWith('.ogg')) {
      mimeType = 'audio/ogg';
    } else if (nameLower.endsWith('.wav')) {
      mimeType = 'audio/wav';
    } else {
      mimeType = 'audio/webm';
    }
  }

  return createJsonResponse({
    status: 'success',
    base64: base64,
    mimeType: mimeType,
    fileName: file.getName()
  });
}

// =========================================================
// 功能 4：教師端儲存評分與評點
// =========================================================
function handleSaveScore(data) {
  const rootFolder = DriveApp.getFolderById(ROOT_FOLDER_ID);
  const sheet = getOrCreateRecordSheet(rootFolder);
  const lastRow = sheet.getLastRow();

  let targetRow = Number(data.rowIndex || 0);
  const fileName = String(data.fileName || '').trim();

  // 防呆比對：確認該列檔名是否相符，不相符則自動搜尋正確列
  if (targetRow >= 2 && targetRow <= lastRow) {
    const existingFileName = String(sheet.getRange(targetRow, 7).getValue() || '').trim();
    if (fileName && existingFileName !== fileName) {
      targetRow = findRowByFileName(sheet, fileName, lastRow);
    }
  } else if (fileName) {
    targetRow = findRowByFileName(sheet, fileName, lastRow);
  }

  if (!targetRow || targetRow < 2) {
    return createJsonResponse({ status: 'error', message: '找不到對應的學生錄音紀錄列' });
  }

  const s1 = Number(data.scorePronunciation || 0);
  const s2 = Number(data.scoreIntonation || 0);
  const s3 = Number(data.scoreFluency || 0);
  const total = s1 + s2 + s3;
  const gradedTime = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');

  const updateValues = [[
    s1,
    s2,
    s3,
    total,
    String(data.advancement || ''),
    String(data.highlights || ''),
    String(data.suggestions || ''),
    String(data.comment || ''),
    gradedTime
  ]];

  sheet.getRange(targetRow, 10, 1, 9).setValues(updateValues);

  return createJsonResponse({
    status: 'success',
    message: '評分已成功儲存！',
    rowIndex: targetRow,
    totalScore: total,
    gradedTime: gradedTime
  });
}

// =========================================================
// 共用輔助函式
// =========================================================
function findRowByFileName(sheet, fileName, lastRow) {
  if (lastRow < 2) return 0;
  const names = sheet.getRange(2, 7, lastRow - 1, 1).getDisplayValues();
  for (let i = 0; i < names.length; i++) {
    if (names[i][0].trim() === fileName) {
      return i + 2;
    }
  }
  return 0;
}

function getOrCreateSubFolder(parentFolder, folderName) {
  const folders = parentFolder.getFoldersByName(folderName);
  if (folders.hasNext()) return folders.next();
  return parentFolder.createFolder(folderName);
}

function getOrCreateRecordSheet(rootFolder) {
  let sheetFile;
  const files = rootFolder.getFilesByName(SHEET_FILE_NAME);

  if (files.hasNext()) {
    sheetFile = files.next();
  } else {
    const ss = SpreadsheetApp.create(SHEET_FILE_NAME);
    sheetFile = DriveApp.getFileById(ss.getId());
    sheetFile.moveTo(rootFolder);
  }

  const ss = SpreadsheetApp.openById(sheetFile.getId());
  const sheet = ss.getSheets()[0];

  // 自動補齊標題列（相容先前已建立的 8 欄舊表，無痛升級為 18 欄評分表）
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(SHEET_HEADERS);
    sheet.setFrozenRows(1);
  } else {
    const currentLastCol = sheet.getLastColumn();
    if (currentLastCol < SHEET_HEADERS.length) {
      sheet.getRange(1, 1, 1, SHEET_HEADERS.length).setValues([SHEET_HEADERS]);
    }
  }

  return sheet;
}

function createJsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
