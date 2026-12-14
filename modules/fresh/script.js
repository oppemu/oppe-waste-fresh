function formatThaiDayMonthYearBE(dateString) {
    if (!dateString) return "";
    const parts = dateString.split("-");
    const dateObj = parts.length === 3
        ? new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
        : new Date(dateString);
    if (Number.isNaN(dateObj.getTime())) return "";
    const months = [
        "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
        "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"
    ];
    return `${dateObj.getDate()} ${months[dateObj.getMonth()]} พ.ศ. ${dateObj.getFullYear() + 543}`;
}

async function compressImageToUnder1MB(file, maxBytes = 1024 * 1024) {
    const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });

    const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = dataUrl;
    });

    const maxDim = 1600;
    let scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    let quality = 0.82;
    let blob = null;

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    for (let i = 0; i < 8; i++) {
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= maxBytes) break;

        if (quality > 0.35) {
            quality -= 0.1;
        } else {
            scale *= 0.8;
        }
    }

    const base64 = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1]);
        r.onerror = reject;
        r.readAsDataURL(blob);
    });

    return {
        fileName: file.name.replace(/\.[^.]+$/, "") + ".jpg",
        mimeType: "image/jpeg",
        base64,
        sizeKB: Math.round((blob ? blob.size : 0) / 1024)
    };
}

document.addEventListener("DOMContentLoaded", () => {
    const staffList = (typeof CONFIG !== "undefined" && Array.isArray(CONFIG.STAFF_LIST))
        ? CONFIG.STAFF_LIST
        : [];
    const delivererTypes = (typeof CONFIG !== "undefined" && Array.isArray(CONFIG.DELIVERER_TYPES))
        ? CONFIG.DELIVERER_TYPES
        : ["Outsource", "บุคลากร"];
    const plantTypes = (typeof CONFIG !== "undefined" && Array.isArray(CONFIG.PLANT_TYPES))
        ? CONFIG.PLANT_TYPES
        : ["เศษกิ่งไม้", "ใบไม้"];
    const departments = (typeof CONFIG !== "undefined" && Array.isArray(CONFIG.DEPARTMENTS))
        ? CONFIG.DEPARTMENTS
        : [];
    const maxImageBytes = (typeof CONFIG !== "undefined" && CONFIG.MAX_IMAGE_BYTES)
        ? CONFIG.MAX_IMAGE_BYTES
        : 1024 * 1024;

    const receiveDateInput = document.getElementById("receiveDate");
    receiveDateInput.valueAsDate = new Date();

    const form = document.getElementById("freshPlantForm");
    const submitBtn = document.getElementById("submitBtn");
    const successPopup = document.getElementById("successPopup");

    const recorderInput = document.getElementById("recorder");
    const recorderDropdown = document.getElementById("recorderDropdown");

    const delivererTypeGroup = document.getElementById("delivererTypeGroup");
    const delivererNameInput = document.getElementById("delivererName");
    const departmentInput = document.getElementById("department");
    const departmentDropdown = document.getElementById("departmentDropdown");
    const plantTypeGroup = document.getElementById("plantTypeGroup");
    const weightKgInput = document.getElementById("weightKg");

    const plantImageInput = document.getElementById("plantImage");
    const fileNameDisplay = document.getElementById("fileNameDisplay");
    const imageStatusEl = document.getElementById("imageStatus");

    let compressedPhoto = null;
    let submitDelayTimer = null;
    let selectedDelivererType = delivererTypes[0] || "";
    let selectedPlantTypes = [];

    function renderDelivererTypeButtons() {
        delivererTypeGroup.innerHTML = "";
        delivererTypes.forEach((optText) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "choice-btn" + (selectedDelivererType === optText ? " active" : "");
            btn.textContent = optText;
            btn.addEventListener("click", () => {
                selectedDelivererType = optText;
                renderDelivererTypeButtons();
            });
            delivererTypeGroup.appendChild(btn);
        });
    }

    function renderPlantTypeButtons() {
        plantTypeGroup.innerHTML = "";
        plantTypes.forEach((optText) => {
            const isSelected = selectedPlantTypes.includes(optText);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "choice-btn" + (isSelected ? " active" : "");
            btn.textContent = (isSelected ? "✓ " : "") + optText;
            btn.addEventListener("click", () => {
                if (isSelected) {
                    selectedPlantTypes = selectedPlantTypes.filter((item) => item !== optText);
                } else {
                    selectedPlantTypes.push(optText);
                }
                renderPlantTypeButtons();
            });
            plantTypeGroup.appendChild(btn);
        });
    }

    function renderRecorderMatches(queryText) {
        const q = (queryText || "").trim();
        const matches = q
            ? staffList.filter((name) => {
                const withoutPrefix = name.replace(/^(นาย|นางสาว|นาง)/, "");
                return name.startsWith(q) || withoutPrefix.startsWith(q);
            })
            : staffList;

        recorderDropdown.innerHTML = "";
        if (!matches.length) {
            recorderDropdown.classList.add("hidden");
            return;
        }

        matches.forEach((name) => {
            const item = document.createElement("div");
            item.className = "autocomplete-item";
            item.textContent = name;
            item.addEventListener("mousedown", (e) => {
                e.preventDefault();
                recorderInput.value = name;
                recorderDropdown.classList.add("hidden");
            });
            recorderDropdown.appendChild(item);
        });
        recorderDropdown.classList.remove("hidden");
    }

    recorderInput.addEventListener("focus", () => renderRecorderMatches(recorderInput.value));
    recorderInput.addEventListener("input", function () {
        renderRecorderMatches(this.value);
    });

    function renderDepartmentMatches(queryText) {
        const q = (queryText || "").trim().toLowerCase();
        const matches = q
            ? departments.filter((dept) => dept.toLowerCase().includes(q))
            : departments;

        departmentDropdown.innerHTML = "";
        if (!matches.length) {
            departmentDropdown.classList.add("hidden");
            return;
        }

        matches.forEach((dept) => {
            const item = document.createElement("div");
            item.className = "autocomplete-item";
            item.textContent = dept;
            item.addEventListener("mousedown", (e) => {
                e.preventDefault();
                departmentInput.value = dept;
                departmentDropdown.classList.add("hidden");
            });
            departmentDropdown.appendChild(item);
        });
        departmentDropdown.classList.remove("hidden");
    }

    departmentInput.addEventListener("focus", () => renderDepartmentMatches(departmentInput.value));
    departmentInput.addEventListener("input", function () {
        renderDepartmentMatches(this.value);
    });

    document.addEventListener("click", (e) => {
        if (!recorderInput.contains(e.target) && !recorderDropdown.contains(e.target)) {
            recorderDropdown.classList.add("hidden");
        }
        if (!departmentInput.contains(e.target) && !departmentDropdown.contains(e.target)) {
            departmentDropdown.classList.add("hidden");
        }
    });

    plantImageInput.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) {
            compressedPhoto = null;
            fileNameDisplay.textContent = "ไม่ได้เลือกไฟล์ใด";
            imageStatusEl.textContent = "";
            return;
        }
        fileNameDisplay.textContent = file.name;
        imageStatusEl.textContent = "กำลังเตรียมรูปภาพ...";
        compressedPhoto = await compressImageToUnder1MB(file, maxImageBytes);
        imageStatusEl.textContent = `แนบแล้ว: ${compressedPhoto.fileName} (${compressedPhoto.sizeKB} KB)`;
    });

    renderDelivererTypeButtons();
    renderPlantTypeButtons();

    const cachedRecorder = localStorage.getItem("cached_fresh_plant_recorder");
    recorderInput.value = cachedRecorder || (staffList[0] || "");

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (submitBtn.disabled) return;

        submitBtn.disabled = true;
        submitBtn.textContent = "กำลังส่ง...";

        const recorderVal = recorderInput.value.trim();
        if (recorderVal) {
            localStorage.setItem("cached_fresh_plant_recorder", recorderVal);
        }

        const now = new Date();
        const payload = new URLSearchParams();
        payload.append("recorder", recorderVal);
        payload.append("receiveDate", formatThaiDayMonthYearBE(receiveDateInput.value) || formatThaiDayMonthYearBE(now.toISOString().slice(0, 10)));
        payload.append("delivererType", selectedDelivererType);
        payload.append("delivererName", delivererNameInput.value.trim());
        payload.append("department", departmentInput.value.trim());
        payload.append("plantType", selectedPlantTypes.join(", "));
        payload.append("weightKg", weightKgInput.value.trim());

        if (compressedPhoto && compressedPhoto.base64) {
            payload.append("imageName", compressedPhoto.fileName);
            payload.append("mimeType", compressedPhoto.mimeType);
            payload.append("imageBase64", compressedPhoto.base64);
        }

        if (typeof CONFIG !== "undefined" && CONFIG.WEB_APP_URL && CONFIG.WEB_APP_URL !== "ใส่_URL_ของ_APPS_SCRIPT_รับพืชสด_ที่นี่") {
            fetch(CONFIG.WEB_APP_URL, {
                method: "POST",
                body: payload,
                mode: "no-cors"
            }).catch((err) => console.error("Background send error:", err));
        }

        if (submitDelayTimer) clearTimeout(submitDelayTimer);
        submitDelayTimer = setTimeout(() => {
            submitBtn.textContent = "บันทึกแล้ว";
            successPopup.classList.remove("hidden");
        }, 3000);
    });

    successPopup.addEventListener("click", function (e) {
        if (e.target === successPopup || e.target.closest(".popup-content")) {
            successPopup.classList.add("hidden");
            form.reset();

            compressedPhoto = null;
            fileNameDisplay.textContent = "ไม่ได้เลือกไฟล์ใด";
            imageStatusEl.textContent = "";
            selectedDelivererType = delivererTypes[0] || "";
            selectedPlantTypes = [];
            renderDelivererTypeButtons();
            renderPlantTypeButtons();

            recorderDropdown.classList.add("hidden");
            departmentDropdown.classList.add("hidden");
            receiveDateInput.valueAsDate = new Date();

            const savedName = localStorage.getItem("cached_fresh_plant_recorder");
            recorderInput.value = savedName || (staffList[0] || "");

            submitBtn.disabled = false;
            submitBtn.textContent = "บันทึกข้อมูล";
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    });
});