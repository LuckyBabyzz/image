
const $ = (selector) => document.querySelector(selector);

const gallery = $("#gallery");
const dialog = $("#adminDialog");
const overlayDialog = $("#overlayDialog");

let images = [];
let token = localStorage.getItem("imageLibraryAdminToken") || "";
let mode = "file";
let toastTimer;
let selectedOverlayImage = null;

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

function overlayMessage(text, error = true) {
  const el = $("#overlayMessage");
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

// 이미지 번호 가져오기
function getImageNumber(item) {
  if (
    item.image_number === null ||
    item.image_number === undefined ||
    item.image_number === ""
  ) {
    return null;
  }

  const number = Number(item.image_number);

  return Number.isInteger(number) && number >= 0
    ? number
    : null;
}

// GIF 이미지인지 확인
function isGifImage(item) {
  const mimeType = String(
    item.mime_type ||
    item.content_type ||
    item.file_type ||
    item.mimeType ||
    ""
  ).toLowerCase();

  if (mimeType.startsWith("image/gif")) {
    return true;
  }

  try {
    const url = new URL(item.image_url, location.origin);

    return url.pathname.toLowerCase().endsWith(".gif");
  } catch {
    return String(item.image_url || "")
      .split("?")[0]
      .toLowerCase()
      .endsWith(".gif");
  }
}

// 이미지 목록 불러오기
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

// 이미지 목록 정렬 및 필터링
function getFilteredImages() {
  const query = $("#search").value.trim().toLowerCase();
  const category = $("#categoryFilter").value;
  const sortType = $("#numberSort").value;
  const rangeType = $("#numberRange").value;

  let filtered = images.filter(item => {
    const number = getImageNumber(item);

    const matchesText =
      `${item.title || ""} ${item.note || ""} ${item.category || ""} ${number ?? ""}`
        .toLowerCase()
        .includes(query);

    const matchesCategory =
      !category || item.category === category;

    let matchesRange = true;

    if (rangeType === "under10000") {
      matchesRange = number !== null && number < 10000;
    }

    if (rangeType === "over10000") {
      matchesRange = number !== null && number >= 10000;
    }

    if (rangeType === "none") {
      matchesRange = number === null;
    }

    return (
      matchesText &&
      matchesCategory &&
      matchesRange
    );
  });

  // 번호 오름차순
  if (sortType === "asc") {
    filtered.sort((a, b) => {
      const aNumber = getImageNumber(a);
      const bNumber = getImageNumber(b);

      if (aNumber === null && bNumber === null) return 0;
      if (aNumber === null) return 1;
      if (bNumber === null) return -1;

      return aNumber - bNumber;
    });
  }

  // 번호 내림차순
  else if (sortType === "desc") {
    filtered.sort((a, b) => {
      const aNumber = getImageNumber(a);
      const bNumber = getImageNumber(b);

      if (aNumber === null && bNumber === null) return 0;
      if (aNumber === null) return 1;
      if (bNumber === null) return -1;

      return bNumber - aNumber;
    });
  }

  // 최신순
  else {
    filtered.sort((a, b) => {
      return new Date(b.created_at || 0) -
        new Date(a.created_at || 0);
    });
  }

  return filtered;
}

// 이미지 카드 출력
function render() {
  const filtered = getFilteredImages();

  $("#imageCount").textContent = `${images.length} IMAGES`;
  $("#resultCount").textContent = `${filtered.length}개`;

  if (!filtered.length) {
    gallery.innerHTML = `
      <div class="empty">
        <div class="empty-icon">▧</div>
        <strong>
          ${images.length
            ? "검색 결과가 없습니다."
            : "아직 등록된 이미지가 없습니다."}
        </strong>
        <p>
          ${images.length
            ? "검색어나 번호, 카테고리를 바꿔보세요."
            : "관리자 메뉴에서 첫 이미지를 등록해 보세요."}
        </p>
      </div>
    `;

    return;
  }

  gallery.innerHTML = filtered.map(item => {
    const isGif = isGifImage(item);
    const imageNumber = getImageNumber(item);

    return `
      <article class="image-card">
        <div class="preview">
          <img
            src="${escapeHtml(item.image_url)}"
            alt="${escapeHtml(item.title)}"
            loading="lazy"
          >

          <span class="source-tag">
            ${isGif
              ? "GIF"
              : item.source_type === "upload"
                ? "UPLOADED"
                : "IMAGE URL"}
          </span>
        </div>

        <div class="card-body">
          <div class="card-top">
            <span class="category">
              ${escapeHtml(item.category || "기타")}
            </span>

            ${imageNumber !== null ? `
              <span class="image-number">
                NO. ${imageNumber}
              </span>
            ` : ""}
          </div>

          <h3>${escapeHtml(item.title)}</h3>

          <div class="note">
            ${escapeHtml(item.note || " ")}
          </div>

          <div class="card-actions">
            ${isGif ? `
              <button
                class="button button-primary"
                data-overlay="${escapeHtml(item.id)}"
              >
                방송용 URL 생성
              </button>
            ` : `
              <button
                class="button button-primary"
                data-copy="${escapeHtml(item.id)}"
              >
                이미지 복사
              </button>
            `}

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
    `;
  }).join("");
}

// 일반 이미지 복사
async function copyImage(item) {
  if (!item) return;

  if (isGifImage(item)) {
    toast("GIF 이미지는 방송용 URL을 사용해 주세요.");
    return;
  }

  try {
    if (!navigator.clipboard || !window.ClipboardItem) {
      throw new Error(
        "이 브라우저는 이미지 복사를 지원하지 않습니다."
      );
    }

    const response = await fetch(item.image_url);

    if (!response.ok) {
      throw new Error("이미지를 불러오지 못했습니다.");
    }

    const blob = await response.blob();

    if (blob.type === "image/gif") {
      toast("GIF 이미지는 방송용 URL을 사용해 주세요.");
      return;
    }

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

    toast(e.message || "이미지 복사에 실패했습니다.");
  }
}

// 방송용 설정값 읽기
function getOverlaySettings() {
  return {
    width: Number($("#overlayWidth").value),
    height: Number($("#overlayHeight").value),
    opacity: Number($("#overlayOpacity").value) / 100,
    keep_aspect_ratio: $("#overlayKeepRatio").checked,
    position_x: Number($("#overlayPositionX").value),
    position_y: Number($("#overlayPositionY").value)
  };
}

// 미리보기 업데이트
function updateOverlayPreview() {
  const settings = getOverlaySettings();
  const image = $("#overlayPreviewImage");

  $("#overlayWidthValue").textContent =
    `${settings.width}px`;

  $("#overlayHeightValue").textContent =
    `${settings.height}px`;

  $("#overlayOpacityValue").textContent =
    `${Math.round(settings.opacity * 100)}%`;

  $("#overlayPositionXValue").textContent =
    `${settings.position_x}%`;

  $("#overlayPositionYValue").textContent =
    `${settings.position_y}%`;

  image.style.opacity = settings.opacity;

  const scale = Math.min(
    1,
    170 / settings.width,
    145 / settings.height
  );

  image.style.width = `${settings.width * scale}px`;
  image.style.height = `${settings.height * scale}px`;

  image.style.objectFit =
    settings.keep_aspect_ratio ? "contain" : "fill";
}

// 방송용 설정창 열기
function openOverlaySettings(item) {
  if (!item || !isGifImage(item)) {
    toast("GIF 이미지에서만 방송용 URL을 생성할 수 있어요.");
    return;
  }

  if (!token) {
    toast("방송용 URL 생성은 관리자 로그인 후 사용할 수 있어요.");
    return;
  }

  selectedOverlayImage = item;

  $("#overlaySourceImage").src = item.image_url;
  $("#overlayPreviewImage").src = item.image_url;
  $("#overlayImageTitle").textContent = item.title;

  $("#overlayWidth").value = 500;
  $("#overlayHeight").value = 300;
  $("#overlayOpacity").value = 100;
  $("#overlayKeepRatio").checked = true;
  $("#overlayPositionX").value = 50;
  $("#overlayPositionY").value = 50;

  $("#overlayUrlArea").hidden = true;
  $("#overlayUrl").value = "";

  overlayMessage("");

  updateOverlayPreview();

  overlayDialog.showModal();
}

// 카드 버튼 이벤트
gallery.addEventListener("click", async e => {
  const copyId =
    e.target.closest("[data-copy]")?.dataset.copy;

  const overlayId =
    e.target.closest("[data-overlay]")?.dataset.overlay;

  const deleteId =
    e.target.closest("[data-delete]")?.dataset.delete;

  if (copyId) {
    return copyImage(
      images.find(x => String(x.id) === copyId)
    );
  }

  if (overlayId) {
    return openOverlaySettings(
      images.find(x => String(x.id) === overlayId)
    );
  }

  if (
    deleteId &&
    confirm("이 이미지를 보관함에서 삭제할까요?")
  ) {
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

// 설정 조절 시 미리보기 갱신
[
  "#overlayWidth",
  "#overlayHeight",
  "#overlayOpacity",
  "#overlayKeepRatio",
  "#overlayPositionX",
  "#overlayPositionY"
].forEach(selector => {
  $(selector).addEventListener(
    "input",
    updateOverlayPreview
  );

  $(selector).addEventListener(
    "change",
    updateOverlayPreview
  );
});

// 방송용 설정 저장 및 URL 생성
$("#createOverlayButton").addEventListener("click", async () => {
  if (
    !selectedOverlayImage ||
    !isGifImage(selectedOverlayImage)
  ) {
    return;
  }

  const button = $("#createOverlayButton");

  button.disabled = true;
  button.textContent = "저장 중...";

  overlayMessage("");

  try {
    const settings = getOverlaySettings();

    const data = await api("/api/overlays", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        image_id: selectedOverlayImage.id,
        ...settings
      })
    });

    const publicToken = data.overlay.public_token;

    const url =
      `${location.origin}/overlay/?id=${encodeURIComponent(publicToken)}`;

    $("#overlayUrl").value = url;
    $("#overlayUrlArea").hidden = false;

    overlayMessage(
      "설정을 저장하고 방송용 URL을 생성했어요.",
      false
    );

    toast("방송용 URL 생성 완료");
  } catch (e) {
    console.error(e);

    overlayMessage(e.message);
  } finally {
    button.disabled = false;
    button.textContent =
      "설정 저장 및 방송용 URL 생성";
  }
});

// 방송용 URL 복사
$("#copyOverlayUrlButton").addEventListener("click", async () => {
  const url = $("#overlayUrl").value;

  if (!url) return;

  try {
    await navigator.clipboard.writeText(url);

    toast("방송용 URL을 복사했어요.");
  } catch (e) {
    $("#overlayUrl").select();

    toast("주소를 선택했어요. Ctrl+C로 복사해 주세요.");
  }
});

// 방송용 설정창 닫기
$("#overlayClose").addEventListener("click", () => {
  overlayDialog.close();
});

overlayDialog.addEventListener("click", e => {
  if (e.target === overlayDialog) {
    overlayDialog.close();
  }
});

// 검색 및 카테고리
$("#search").addEventListener("input", render);
$("#categoryFilter").addEventListener("change", render);

// 번호 정렬 및 필터
$("#numberSort").addEventListener("change", render);
$("#numberRange").addEventListener("change", render);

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
