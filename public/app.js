
const $ = (s) => document.querySelector(s);

const gallery = $("#gallery");
const dialog = $("#adminDialog");

let images = [];
let token = localStorage.getItem("imageLibraryAdminToken") || "";
let mode = "file";
let toastTimer;

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove("show");
  }, 2300);
}

function message(text, error = true) {
  const el = $("#dialogMessage");
  el.textContent = text;
  el.style.color = error ? "#f0a3a3" : "#9ddbb5";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(path, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "요청에 실패했습니다.");
  }

  return data;
}

async function loadImages() {
  try {
    const data = await api("/api/images");

    images = data.images || [];

    render();
  } catch (e) {
    gallery.innerHTML = `
      <div class="empty">
        <div class="empty-icon">!</div>
        <strong>${escapeHtml(e.message)}</strong>
        <p>Supabase 연결 및 테이블 설정을 확인해 주세요.</p>
      </div>
    `;
  }
}

function render() {
  const query = $("#search").value.trim().toLowerCase();
  const category = $("#categoryFilter").value;

  const filtered = images.filter(item => {
    const matchesText =
      `${item.title} ${item.note || ""} ${item.category || ""}`
        .toLowerCase()
        .includes(query);

    return matchesText && (!category || item.category === category);
  });

  $("#imageCount").textContent = `${images.length} IMAGES`;
  $("#resultCount").textContent = `${filtered.length}개`;

  if (!filtered.length) {
    gallery.innerHTML = `
      <div class="empty">
        <div class="empty-icon">▧</div>
        <strong>
          ${images.length ? "검색 결과가 없습니다." : "아직 등록된 이미지가 없습니다."}
        </strong>
        <p>
          ${images.length
            ? "검색어나 카테고리를 바꿔보세요."
            : "관리자 메뉴에서 첫 이미지를 등록해 보세요."}
        </p>
      </div>
    `;
    return;
  }

  gallery.innerHTML = filtered.map(item => `
    <article class="image-card">
      <div class="preview">
        <img
          src="${escapeHtml(item.image_url)}"
          alt="${escapeHtml(item.title)}"
          loading="lazy"
        >
        <span class="source-tag">
          ${item.source_type === "upload" ? "UPLOADED" : "IMAGE URL"}
        </span>
      </div>

      <div class="card-body">
        <div class="card-top">
          <span class="category">${escapeHtml(item.category)}</span>
        </div>

        <h3>${escapeHtml(item.title)}</h3>

        <div class="note">${escapeHtml(item.note || " ")}</div>

        <div class="card-actions">
          <button
            class="button button-primary"
            data-copy="${escapeHtml(item.id)}"
          >
            이미지 복사
          </button>

          <button
            class="button"
            data-link="${escapeHtml(item.id)}"
          >
            링크 복사
          </button>

          <button
            class="button"
            data-download="${escapeHtml(item.id)}"
          >
            저장
          </button>

          ${token ? `
            <button
              class="button delete-button"
              title="삭제"
              data-delete="${escapeHtml(item.id)}"
            >×</button>
          ` : ""}
        </div>
      </div>
    </article>
  `).join("");
}

// 이미지 복사
async function copyImage(item) {
  if (!item) return;

  try {
    if (!navigator.clipboard || !window.ClipboardItem) {
      throw new Error("이 브라우저는 이미지 복사를 지원하지 않습니다.");
    }

    const response = await fetch(item.image_url, {
      mode: "cors"
    });

    if (!response.ok) {
      throw new Error("이미지를 가져오지 못했습니다.");
    }

    const blob = await response.blob();

    // GIF 원본 애니메이션 유지 시도
    if (blob.type === "image/gif") {
      const html = `
        <img
          src="${escapeHtml(item.image_url)}"
          alt="${escapeHtml(item.title)}"
        >
      `;

      const clipboardData = {
        "text/html": new Blob(
          [html],
          { type: "text/html" }
        ),

        "text/plain": new Blob(
          [item.image_url],
          { type: "text/plain" }
        )
      };

      // 브라우저가 GIF 클립보드 형식을 지원하면 원본도 추가
      if (
        typeof ClipboardItem.supports === "function" &&
        ClipboardItem.supports("image/gif")
      ) {
        clipboardData["image/gif"] = blob;
      }

      await navigator.clipboard.write([
        new ClipboardItem(clipboardData)
      ]);

      toast("GIF 복사를 완료했어요. SOOP에서 움직이는지 확인해 주세요.");
      return;
    }

    // 일반 이미지는 PNG로 복사
    const bitmap = await createImageBitmap(blob);

    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;

    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);

    bitmap.close();

    const pngBlob = await new Promise(resolve => {
      canvas.toBlob(resolve, "image/png");
    });

    if (!pngBlob) {
      throw new Error("이미지 변환에 실패했습니다.");
    }

    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": pngBlob
      })
    ]);

    toast("이미지를 복사했어요.");

  } catch (e) {
    console.error(e);

    toast(
      e.message ||
      "복사에 실패했습니다. 이미지 저장을 이용해 주세요."
    );
  }
}

// 이미지 주소 복사
async function copyImageLink(item) {
  if (!item) return;

  try {
    await navigator.clipboard.writeText(item.image_url);
    toast("이미지 주소를 복사했어요.");
  } catch (e) {
    console.error(e);
    toast("이미지 주소 복사에 실패했습니다.");
  }
}

// 이미지 저장
async function downloadImage(item) {
  if (!item) return;

  try {
    const response = await fetch(item.image_url, {
      mode: "cors"
    });

    if (!response.ok) {
      throw new Error();
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    const extension = {
      "image/png": ".png",
      "image/jpeg": ".jpg",
      "image/webp": ".webp",
      "image/gif": ".gif",
      "image/avif": ".avif"
    }[blob.type] || "";

    const a = document.createElement("a");

    a.href = objectUrl;
    a.download =
      (item.title.replace(/[\\/:*?"<>|]/g, "_") || "image") +
      extension;

    document.body.appendChild(a);
    a.click();
    a.remove();

    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);

  } catch (e) {
    window.open(item.image_url, "_blank", "noopener");
    toast("새 창에서 이미지를 열었어요. 이미지 메뉴에서 저장해 주세요.");
  }
}

// 이미지 카드 버튼 이벤트
gallery.addEventListener("click", async e => {
  const copyId = e.target.closest("[data-copy]")?.dataset.copy;
  const linkId = e.target.closest("[data-link]")?.dataset.link;
  const downloadId = e.target.closest("[data-download]")?.dataset.download;
  const deleteId = e.target.closest("[data-delete]")?.dataset.delete;

  if (copyId) {
    return copyImage(
      images.find(x => String(x.id) === copyId)
    );
  }

  if (linkId) {
    return copyImageLink(
      images.find(x => String(x.id) === linkId)
    );
  }

  if (downloadId) {
    return downloadImage(
      images.find(x => String(x.id) === downloadId)
    );
  }

  if (deleteId && confirm("이 이미지를 보관함에서 삭제할까요?")) {
    try {
      await api(`/api/images/${deleteId}`, {
        method: "DELETE"
      });

      toast("삭제했습니다.");
      await loadImages();

    } catch (err) {
      toast(err.message);
    }
  }
});

// 검색 및 카테고리
$("#search").addEventListener("input", render);
$("#categoryFilter").addEventListener("change", render);

// 관리자 메뉴 열기
$("#adminOpen").addEventListener("click", () => {
  message("");

  $("#loginPanel").hidden = !!token;
  $("#uploadPanel").hidden = !token;

  dialog.showModal();
});

// 관리자 메뉴 닫기
dialog.addEventListener("click", e => {
  if (
    e.target === dialog ||
    e.target.closest("[data-close]")
  ) {
    dialog.close();
  }
});

// 관리자 로그인
$("#loginButton").addEventListener("click", async () => {
  try {
    const data = await api("/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        password: $("#password").value
      })
    });

    token = data.token;

    localStorage.setItem(
      "imageLibraryAdminToken",
      token
    );

    $("#loginPanel").hidden = true;
    $("#uploadPanel").hidden = false;

    $("#password").value = "";

    message("관리자 로그인 완료", false);
    render();

  } catch (e) {
    message(e.message);
  }
});

// 엔터키 로그인
$("#password").addEventListener("keydown", e => {
  if (e.key === "Enter") {
    $("#loginButton").click();
  }
});

// 등록 방식 변경
document.querySelectorAll("[data-mode]").forEach(button => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;

    document.querySelectorAll("[data-mode]").forEach(b => {
      b.classList.toggle("active", b === button);
    });

    $("#fileField").hidden = mode !== "file";
    $("#urlField").hidden = mode !== "url";

    $("#fileInput").required = mode === "file";
    $("#urlInput").required = mode === "url";
  });
});

// 이미지 등록
$("#addForm").addEventListener("submit", async e => {
  e.preventDefault();

  const form = e.currentTarget;
  const body = new FormData(form);

  if (mode === "url") {
    body.delete("file");
  } else {
    body.delete("url");
  }

  $("#saveButton").disabled = true;
  $("#saveButton").textContent = "등록 중...";

  try {
    await api("/api/images", {
      method: "POST",
      body
    });

    form.reset();

    message("이미지를 등록했습니다.", false);
    toast("이미지를 등록했어요.");

    await loadImages();

  } catch (err) {
    message(err.message);

  } finally {
    $("#saveButton").disabled = false;
    $("#saveButton").textContent = "이미지 등록";
  }
});

// 관리자 로그아웃
$("#logoutButton").addEventListener("click", () => {
  token = "";

  localStorage.removeItem("imageLibraryAdminToken");

  $("#uploadPanel").hidden = true;
  $("#loginPanel").hidden = false;

  render();

  message("로그아웃했습니다.", false);
});

// 최초 이미지 불러오기
loadImages();
