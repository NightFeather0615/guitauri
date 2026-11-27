import { useSignal } from "@preact/signals";
import { useRef } from "preact/hooks";
import { history } from "../engine";
import { bestSpeed, dayOf, lastSession, type SessionRecord } from "../history";
import { addFile, EXERCISE_PIECES, type Piece, removeFile } from "../library";
import { files, practise, refreshFiles } from "../store";

/** When a piece was last practised, in words. */
function lastPractised(records: readonly SessionRecord[], id: string, now: number): string {
  const last = lastSession(records, id);
  if (last === null) {
    return "—";
  }
  const days = Math.round(
    (new Date(dayOf(now)).getTime() - new Date(dayOf(last.startedAt)).getTime()) / 86400000,
  );
  return days <= 0 ? "今天" : days === 1 ? "昨天" : `${days} 天前`;
}

function Row({ piece, onRemove }: { piece: Piece; onRemove?: () => void }) {
  const records = history.value;
  const best = bestSpeed(records, piece.id);
  const practised = lastSession(records, piece.id) !== null;
  return (
    <tr>
      <th scope="row">{piece.name}</th>
      <td>
        {best === null ? (
          <span class="muted">{practised ? "還沒有一輪命中九成" : "還沒練過"}</span>
        ) : (
          <div class="row" style={{ gap: "10px" }}>
            <div class="meter" style={{ width: "72px" }} aria-hidden="true">
              <div style={{ width: `${Math.min(100, best)}%`, background: best >= 100 ? "var(--hit-fill)" : undefined }} />
            </div>
            <span class="num">{best}% 速度</span>
          </div>
        )}
      </td>
      <td class="muted">{lastPractised(records, piece.id, Date.now())}</td>
      <td>
        <div class="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
          {onRemove !== undefined && (
            <button type="button" class="button" aria-label={`移除 ${piece.name}`} onClick={onRemove}>
              移除
            </button>
          )}
          <button type="button" class="button" aria-label={`練習 ${piece.name}`} onClick={() => practise(piece.id)}>
            練習
          </button>
        </div>
      </td>
    </tr>
  );
}

function Table({ pieces, removable }: { pieces: Piece[]; removable: boolean }) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">名稱</th>
          <th scope="col">最佳成績</th>
          <th scope="col">上次練習</th>
          <th scope="col">
            <span class="sr-only">動作</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {pieces.map((piece) => (
          <Row
            key={piece.id}
            piece={piece}
            onRemove={
              removable
                ? () => {
                    void removeFile(piece.id).then(refreshFiles);
                  }
                : undefined
            }
          />
        ))}
      </tbody>
    </table>
  );
}

export function Library() {
  const input = useRef<HTMLInputElement>(null);
  const over = useSignal(false);
  const error = useSignal("");

  const importFiles = async (list: FileList | null) => {
    error.value = "";
    for (const file of list ?? []) {
      try {
        await addFile(file.name, await file.arrayBuffer());
      } catch (reason) {
        error.value = `「${file.name}」讀不出來：${reason instanceof Error ? reason.message : String(reason)}`;
      }
    }
    await refreshFiles();
  };

  return (
    <div class="column">
      <header class="row">
        <h1 class="grow">曲庫</h1>
        <button type="button" class="button primary" onClick={() => input.current?.click()}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
          </svg>
          匯入樂譜
        </button>
        <input
          ref={input}
          id="import"
          type="file"
          multiple
          hidden
          accept=".gp,.gp3,.gp4,.gp5,.gpx,.musicxml,.mxl,.xml,.capx"
          onChange={(event) => {
            void importFiles(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />
      </header>

      <section class="stack" aria-labelledby="mine-title">
        <h2 id="mine-title">我的樂譜</h2>
        {error.value !== "" && <div class="message" role="alert">{error.value}</div>}
        {files.value.length > 0 && (
          <div class="card table-scroll">
            <Table pieces={files.value} removable />
          </div>
        )}
        <div
          class={`drop ${over.value ? "over" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            over.value = true;
          }}
          onDragLeave={() => {
            over.value = false;
          }}
          onDrop={(event) => {
            event.preventDefault();
            over.value = false;
            void importFiles(event.dataTransfer?.files ?? null);
          }}
        >
          <div style={{ fontWeight: 500 }}>把樂譜檔拖到這裡，或按「匯入樂譜」</div>
          <div class="small muted">
            支援 Guitar Pro（.gp、.gp5、.gpx）與 MusicXML。樂譜只存在這台裝置上。匯入後可以選音軌、只練其中幾個小節。
          </div>
        </div>
      </section>

      <section class="card table-scroll" aria-labelledby="basics-title">
        <div class="row spread" style={{ padding: "18px 20px 6px" }}>
          <h2 id="basics-title">基礎練習</h2>
          <span class="small muted">{EXERCISE_PIECES.length} 首</span>
        </div>
        <Table pieces={EXERCISE_PIECES} removable={false} />
      </section>
    </div>
  );
}
