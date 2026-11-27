
/**
 * ============================================================================
 * 직원 포털
 * ============================================================================
 * 화면 구성
 *   #/home           홈
 *   #/search?page=1  전체 고객 목록
 *   #/customer/1     고객 상세
 *   #/logs           내 접근 기록
 *
 * 고객 기본정보
 *   - 이름
 *   - 전화번호
 *   - 생년월일
 *
 * 기존 정보 유형 / 민감도 / 개별 파기 요청 UI 제거
 * ============================================================================
 */

(function () {
    'use strict';

    const {
        esc,
        $,
        $$,
        fmt,
        badge,
        isOffHours,
        empty,
        ICON
    } = window.UI;

    const api = window.api;
    const CFG = window.APP_CONFIG;

    const PAGE_SIZE = 20;

    /* ================================================================
     * 앱 생성
     * ================================================================ */

    const app = window.UI.createApp({
        role: 'EMPLOYEE',
        loginPage: 'login.html',
        brand: '직원 포털',
        defaultRoute: 'home',

        nav: [
            {
                hash: '#/home',
                label: '홈',
                icon: ICON.home
            },
            {
                hash: '#/search',
                label: '고객 조회',
                icon: ICON.search,
                match: ['#/customer/']
            },
            {
                hash: '#/logs',
                label: '내 접근 기록',
                icon: ICON.list
            }
        ],

        routes: {
            'home': renderHome,
            'search': renderCustomerList,
            'customer/:id': renderCustomer,
            'logs': renderLogs
        }
    });

    if (!app) return;

    /* ================================================================
     * 공통 함수
     * ================================================================ */

    function actionName(action) {
        const names = {
            VIEW: '열람',
            EDIT: '수정',
            DOWNLOAD: '다운로드',
            DELETE: '삭제',
            CREATE: '추가'
        };

        return names[action] || action || '-';
    }

    function actionBadge(action) {
        if (
            ['VIEW', 'EDIT', 'DOWNLOAD', 'DELETE'].includes(action)
        ) {
            return badge.action(action);
        }

        return `<span class="tag">${esc(actionName(action))}</span>`;
    }

    function dateValue(value) {
        if (!value) return '-';
        return fmt.date(value);
    }

    function dateTimeValue(value) {
        if (!value) return '-';
        return fmt.dateTime(value);
    }

    /* ================================================================
     * 1. 홈
     * ================================================================ */

    async function renderHome(view, params, alive) {
        const me = app.session;

        app.setTitle(
            `${me.name}님, 안녕하세요`,
            ''
        );

        const [logs, reviewed] = await Promise.all([
            api.getMyAccessLogs(7), CFG.USE_MOCK ? [] : api.getReviewedRequests()
        ]);

        if (!alive()) return;

        const todayKey = new Date().toDateString();

        const today = logs.filter((l) =>
            new Date(l.accessedAt).toDateString() === todayKey
        );

        const downloads = logs.filter((l) =>
            l.actionType === 'DOWNLOAD'
        );

        const offHours = logs.filter((l) =>
            (l.simulatedOffHours || isOffHours(l.accessedAt))
        );

        const seen = new Map();

        logs.forEach((l) => {
            if (!seen.has(l.customerId)) {
                seen.set(l.customerId, l);
            }
        });

        const recent = [...seen.values()].filter((log) => log.customerId != null && !log.deleted).slice(0, 6);

        view.innerHTML = `
            ${reviewed.length ? `
            <section class="panel">
                <div class="panel__head"><h2 class="panel__title">차단 요청 검토 결과</h2></div>
                <div class="panel__body">
                    ${reviewed.map((item) => `<p>${esc(actionName(item.action))} · ${esc(item.customerIds.join(', ') || '신규 고객')}
                        <span class="muted">${esc(item.message || '')}</span>
                        ${item.available ? `<button class="btn btn--ghost btn--sm" type="button" data-review-result="${item.id}">
                            ${item.action === 'DOWNLOAD' ? '승인된 CSV 받기' : '승인된 원문 보기'}</button>` : ''}</p>`).join('')}
                </div>
            </section>` : ''}

            <section class="panel">
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">
                            고객 정보 관리
                        </h2>

                        <p class="panel__desc">
                            고객번호로 검색하고, 사유를 입력해 고객 정보를 열람할 수 있습니다.
                        </p>
                    </div>

                    <a
                        class="btn btn--primary"
                        href="#/search"
                    >
                        고객 목록 보기
                    </a>
                </div>
            </section>

            <section class="tiles" aria-label="내 처리 현황">

                <a class="tile" href="#/logs">
                    <p class="tile__label">오늘 열람</p>

                    <p class="tile__value">
                        ${today.filter((l) =>
                            l.actionType === 'VIEW'
                        ).length}
                        <small>건</small>
                    </p>

                    <p class="tile__sub">
                        오늘 전체 처리 ${today.length}건
                    </p>
                </a>

                <a class="tile" href="#/logs">
                    <p class="tile__label">
                        최근 7일 접근
                    </p>

                    <p class="tile__value">
                        ${logs.length}
                        <small>건</small>
                    </p>

                    <p class="tile__sub">
                        고객 ${seen.size}명
                    </p>
                </a>

                <a
                    class="tile ${downloads.length ? 'tile--warn' : ''}"
                    href="#/logs?action=DOWNLOAD"
                >
                    <p class="tile__label">
                        최근 7일 다운로드
                    </p>

                    <p class="tile__value">
                        ${downloads.length}
                        <small>건</small>
                    </p>

                    <p class="tile__sub">
                        다운로드 기록 확인
                    </p>
                </a>

                <a class="tile" href="#/logs">
                    <p class="tile__label">
                        업무시간 외 접근
                    </p>

                    <p class="tile__value">
                        ${offHours.length}
                        <small>건</small>
                    </p>

                    <p class="tile__sub">
                        최근 7일 기준
                    </p>
                </a>

            </section>

            ${offHours.length ? `
                <div
                    class="notice notice--alert"
                    role="note"
                >
                    <span>
                        <b>
                            업무시간 외 접근
                            ${offHours.length}건
                        </b>
                        이 최근 7일 기록에 있습니다.
                    </span>

                    <a
                        class="btn btn--ghost btn--sm"
                        href="#/logs"
                    >
                        기록 보기
                    </a>
                </div>
            ` : ''}

            <div class="grid grid--3-1">

                <section class="panel">
                    <div class="panel__head">
                        <div>
                            <h2 class="panel__title">
                                최근 조회한 고객
                            </h2>

                            <p class="panel__desc">
                                최근 7일 동안 처리한 고객입니다.
                            </p>
                        </div>
                    </div>

                    <div class="panel__body--flush">
                        ${recent.length ? `
                            <ul class="recent">
                                ${recent.map((l) => `
                                    <li>
                                        <a href="#/customer/${l.customerId}">
                                            <b>
                                                ${esc(l.customerName)}
                                            </b>

                                            <time datetime="${esc(l.accessedAt)}">
                                                ${fmt.relative(l.accessedAt)}
                                            </time>

                                            <span>
                                                ${esc(actionName(l.actionType))}
                                            </span>
                                        </a>
                                    </li>
                                `).join('')}
                            </ul>
                        ` : empty(
                            '아직 조회한 고객이 없습니다',
                            '고객 목록에서 고객을 선택해 보세요.'
                        )}
                    </div>
                </section>

                <section class="panel">
                    <div class="panel__head">
                        <h2 class="panel__title">
                            개인정보 처리 원칙
                        </h2>
                    </div>

                    <div class="panel__body">
                        <ul class="rules">
                            <li>
                                고객정보는 업무 목적으로만 사용합니다.
                            </li>

                            <li>
                                개인정보 처리 내역은 기록됩니다.
                            </li>

                            <li>
                                업무시간 외 접근은 이상 탐지 대상입니다.
                            </li>

                            <li>
                                대량 다운로드 및 과도한 삭제는
                                권한 차단 대상이 될 수 있습니다.
                            </li>
                        </ul>
                    </div>
                </section>

            </div>
        `;
    }

    /* ================================================================
     * 2. 페이지 이동
     * ================================================================ */

    /* ================================================================
     * 페이지 이동 버튼
     * ================================================================ */

    function pagerHTML(page, totalPages) {
        if (totalPages <= 1) return '';

        const from = Math.max(
            1,
            Math.min(page - 2, totalPages - 4)
        );

        const to = Math.min(totalPages, from + 4);
        const nums = [];

        for (let p = from; p <= to; p++) {
            nums.push(`
                <button
                    class="btn ${
                        p === page ? 'btn--primary' : 'btn--ghost'
                    } btn--sm"
                    data-page="${p}"
                    ${p === page ? 'aria-current="page"' : ''}
                >
                    ${p}
                </button>
            `);
        }

        return `
            <nav
                class="btn-row"
                aria-label="페이지 이동"
                style="justify-content:center;padding:16px"
            >
                <button
                    class="btn btn--ghost btn--sm"
                    data-page="${page - 1}"
                    ${page <= 1 ? 'disabled' : ''}
                >
                    이전
                </button>

                ${nums.join('')}

                <button
                    class="btn btn--ghost btn--sm"
                    data-page="${page + 1}"
                    ${page >= totalPages ? 'disabled' : ''}
                >
                    다음
                </button>
            </nav>
        `;
        $$('[data-review-result]', view).forEach((button) => button.addEventListener('click', async () => {
            button.disabled = true;
            const request = reviewed.find((item) => item.id === Number(button.dataset.reviewResult));
            try {
                const result = await api.receiveReviewedResult(request.id);
                if (request.action === 'DOWNLOAD') {
                    window.UI.downloadCSV('﻿' + result.content, result.fileName);
                } else if (alive()) {
                    const popup = window.UI.modal({
                        title: '승인된 고객 원문',
                        body: `<p>${esc(result.name)} · ${esc(result.phone || '-')} · ${esc(result.birthDate)}</p>`,
                        cancelText: '닫기'
                    });
                    setTimeout(() => popup.close(), 30000);
                }
                button.textContent = '수령 완료';
            } catch (error) {
                button.disabled = false;
                window.UI.toast(error.message, 'error');
            }
        }));

    }

    /* ================================================================
     * 3. 고객 목록
     * ================================================================ */


    async function renderCustomerList(view, params, alive) {
        app.setTitle('고객 조회', '');

        view.innerHTML = `
            <section class="panel" id="result">
                ${window.UI.loading('고객 목록을 불러오는 중')}
            </section>
        `;

        const box = $('#result', view);
        let customers = await api.getCustomers();

        if (!alive()) return;

        const state = {
            keyword: '',
            page: Math.max(1, Number(params.page) || 1),
            selected: new Set(),
            busy: false,

            // 고객번호 오름차순이 기본값
            sortKey: 'customerId',
            sortDirection: 'asc'
        };
        function sortIcon(key) {
            if (state.sortKey !== key) {
                return '<span class="sort-icon">↕</span>';
            }

            return state.sortDirection === 'asc'
                ? '<span class="sort-icon">▲</span>'
                : '<span class="sort-icon">▼</span>';
        }

        function draw() {
            const keyword = state.keyword.trim().toLowerCase();

            const list = customers.filter((c) =>
                String(c.customerId).includes(keyword)
            );

            const direction = state.sortDirection === 'asc' ? 1 : -1;
            list.sort((a, b) => {
                const byNumber = a.customerId - b.customerId;
                if (state.sortKey === 'name') {
                    const byName = (a.name || '').localeCompare(b.name || '', 'ko');
                    return byName * direction || byNumber;
                }
                return byNumber * direction;
            });

            const totalPages = Math.max(
                1,
                Math.ceil(list.length / PAGE_SIZE)
            );

            state.page = Math.min(state.page, totalPages);

            const rows = list.slice(
                (state.page - 1) * PAGE_SIZE,
                state.page * PAGE_SIZE
            );

            const allChecked =
                rows.length > 0 &&
                rows.every((c) => state.selected.has(c.customerId));

            app.setTitle(
                '고객 조회',
                `전체 ${customers.length}명`
            );

            box.innerHTML = `
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">고객 목록</h2>
                        <p class="panel__desc">
                            검색 결과 ${list.length}명 /
                            전체 ${customers.length}명
                        </p>
                    </div>

                    <button
                        class="btn btn--primary"
                        id="btnAddCustomer"
                    >
                        + 고객 추가
                    </button>
                </div>

                <div class="panel__body">
                    <label class="field">
                        <span class="field__label">고객 검색</span>
                        <input
                            class="input"
                            id="customerSearch"
                            type="search"
                            placeholder="고객번호 검색"
                            value="${esc(state.keyword)}"
                        >
                    </label>
                </div>

                <div class="panel__body"
                    style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">

                    <span id="selectedCount">
                        <b>${state.selected.size}명</b> 선택됨
                    </span>

                    <div class="btn-row">
                        <button
                            class="btn btn--ghost btn--sm"
                            id="btnClearSelection"
                            ${state.selected.size ? '' : 'disabled'}
                        >
                            선택 해제
                        </button>

                        <button
                            class="btn btn--primary btn--sm"
                            id="btnBulkDownload"
                            ${state.selected.size ? '' : 'disabled'}
                        >
                            선택 다운로드
                        </button>

                        <button
                            class="btn btn--ghost btn--sm"
                            id="btnBulkDelete"
                            ${state.selected.size ? '' : 'disabled'}
                        >
                            선택 삭제
                        </button>
                    </div>
                </div>

                <div class="panel__body--flush table-wrap">
                    ${rows.length ? `
                        <table class="table">
                            <thead>
                                <tr>
                                    <th style="width:48px">
                                        <input
                                            type="checkbox"
                                            id="selectAll"
                                            aria-label="현재 페이지 전체 선택"
                                            ${allChecked ? 'checked' : ''}
                                        >
                                    </th>
                                    <th style="text-align:left">
                                        <button
                                            type="button"
                                            class="sort-btn"
                                            data-sort="customerId"
                                        >
                                            고객번호
                                            ${sortIcon('customerId')}
                                        </button>
                                    </th>

                                    <th>
                                        <button type="button" class="sort-btn" data-sort="name">
                                            이름 ${sortIcon('name')}
                                        </button>
                                    </th>
                                    <th>생년월일</th>

                                    <th>전화번호</th>
                                    <th></th>
                                </tr>
                            </thead>

                            <tbody>
                                ${rows.map((c) => `
                                    <tr class="is-link"
                                        data-id="${c.customerId}">
                                        <td>
                                            <input
                                                type="checkbox"
                                                class="customer-check"
                                                value="${c.customerId}"
                                                aria-label="고객번호 ${c.customerId} 선택"
                                                ${state.selected.has(c.customerId)
                                                    ? 'checked' : ''}
                                            >
                                        </td>
                                        <td class="muted" style="text-align:left">
                                            ${c.customerId}
                                        </td>
                                        <td class="cell-main">
                                            ${esc(c.name)}
                                        </td>
                                        <td>
                                            ${esc(c.birthDate || '-')}
                                        </td>
                                        <td class="mono">
                                            ${esc(c.phone || '-')}
                                        </td>
                                        <td>
                                            <a
                                                class="btn btn--ghost btn--sm"
                                                href="#/customer/${c.customerId}"
                                            >
                                                상세
                                            </a>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    ` : empty('검색 결과가 없습니다')}
                </div>

                ${pagerHTML(state.page, totalPages)}
            `;

            // 고객번호, 이름, 생년월일 정렬
            $$('[data-sort]', box).forEach((button) => {
                button.addEventListener('click', () => {
                    const key = button.dataset.sort;

                    if (state.sortKey === key) {
                        // 같은 열을 누르면 오름차순 ↔ 내림차순
                        state.sortDirection =
                            state.sortDirection === 'asc'
                                ? 'desc'
                                : 'asc';
                    } else {
                        // 다른 열을 누르면 오름차순부터 시작
                        state.sortKey = key;
                        state.sortDirection = 'asc';
                    }

                    // 정렬 시 첫 페이지로 이동
                    state.page = 1;

                    draw();
                });
            });

            const selectAll = $('#selectAll', box);

            if (selectAll) {
                selectAll.indeterminate =
                    rows.some((c) => state.selected.has(c.customerId)) &&
                    !allChecked;
            }

            $('#customerSearch', box).addEventListener('input', (e) => {
                const cursor = e.target.selectionStart;
                state.keyword = e.target.value;
                state.page = 1;
                draw();

                const input = $('#customerSearch', box);
                input.focus();

                if (cursor !== null) {
                    input.setSelectionRange(cursor, cursor);
                }
            });

            $('#btnAddCustomer', box).addEventListener(
                'click',
                openCreateCustomer
            );

            if (selectAll) {
                selectAll.addEventListener('change', (e) => {
                    rows.forEach((c) => {
                        if (e.target.checked) {
                            state.selected.add(c.customerId);
                        } else {
                            state.selected.delete(c.customerId);
                        }
                    });

                    draw();
                });
            }

            $$('.customer-check', box).forEach((checkbox) => {
                checkbox.addEventListener('change', (e) => {
                    const id = Number(e.target.value);

                    if (e.target.checked) {
                        state.selected.add(id);
                    } else {
                        state.selected.delete(id);
                    }

                    draw();
                });
            });

            $('#btnClearSelection', box).addEventListener('click', () => {
                state.selected.clear();
                draw();
            });

            $$('tr.is-link', box).forEach((tr) => {
                tr.addEventListener('click', (e) => {
                    if (e.target.closest('a, input, button, label')) {
                        return;
                    }

                    location.hash = `#/customer/${tr.dataset.id}`;
                });
            });

            $$('button[data-page]', box).forEach((btn) => {
                btn.addEventListener('click', () => {
                    if (btn.disabled) return;

                    state.page = Number(btn.dataset.page);
                    draw();
                });
            });

            $('#btnBulkDownload', box).addEventListener(
                'click',
                () => runBulkAction('DOWNLOAD')
            );

            $('#btnBulkDelete', box).addEventListener(
                'click',
                () => runBulkAction('DELETE')
            );
        }

        async function runBulkAction(action) {
            if (state.busy || state.selected.size === 0) return;

            const ids = [...state.selected];
            const isDelete = action === 'DELETE';
            const label = isDelete ? '삭제' : '다운로드';

            const reason = prompt(
                `선택한 고객 ${ids.length}명의 ${label} 사유를 입력하세요.\n` +
                '처리 사유는 5자 이상 입력해야 합니다.'
            );

            if (reason === null) return;

            if (reason.trim().length < 5) {
                alert('처리 사유는 5자 이상 입력해야 합니다.');
                return;
            }

            const message = isDelete
                ? `고객 ${ids.length}명을 일괄 삭제하시겠습니까?\n` +
                '삭제한 고객은 직원 화면에서 조회할 수 없습니다.'
                : `고객 ${ids.length}명의 개인정보를 CSV로 다운로드하시겠습니까?`;

            if (!confirm(message)) return;

            state.busy = true;

            try {
                // 실제 일괄 처리 API는 다음 단계에서 연결
                const method = isDelete
                    ? api.bulkDeleteCustomers
                    : api.bulkDownloadCustomers;

                if (typeof method !== 'function') {
                    throw new Error(
                        '일괄 처리 API가 아직 연결되지 않았습니다.'
                    );
                }

                const result = await method.call(api, ids, reason.trim());

                if (!alive()) return;

                if (!isDelete) {
                    const blob = new Blob(
                        ['\uFEFF' + result.content],
                        {
                            type: result.mimeType ||
                                'text/csv;charset=utf-8'
                        }
                    );

                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');

                    link.href = url;
                    link.download =
                        result.fileName || 'selected_customers.csv';

                    document.body.appendChild(link);
                    link.click();
                    link.remove();

                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                } else {
                    customers = customers.filter(
                        (c) => !ids.includes(c.customerId)
                    );
                }

                state.selected.clear();
                alert(`${ids.length}명 ${label} 처리가 완료되었습니다.`);
                draw();

            } catch (e) {
                if (e.code !== 'ACCOUNT_DISABLED') {
                    alert(e.message || `일괄 ${label} 처리 실패`);
                }
            } finally {
                state.busy = false;
            }
        }

        draw();
    }

    /* ================================================================
     * 신규 고객 추가
     * ================================================================ */

    async function openCreateCustomer() {
        const name = prompt('신규 고객 이름을 입력하세요.');

        if (name === null) return;

        if (!name.trim()) {
            alert('고객 이름을 입력해야 합니다.');
            return;
        }

        const phone = prompt(
            '전화번호를 입력하세요.\n형식: 010-0000-0000'
        );

        if (phone === null) return;

        const birthDate = prompt(
            '생년월일을 입력하세요.\n형식: YYYY-MM-DD'
        );

        if (birthDate === null) return;

        const reason = prompt(
            '고객 추가 사유를 입력하세요.\n5자 이상'
        );

        if (reason === null) return;

        if (reason.trim().length < 5) {
            alert('처리 사유는 5자 이상 입력해야 합니다.');
            return;
        }

        if (!confirm(
            `${name.trim()} 고객을 추가하시겠습니까?`
        )) {
            return;
        }

        try {
            const customer = await api.createCustomer({
                name: name.trim(),
                phone: phone.trim(),
                birthDate: birthDate.trim(),
                reason: reason.trim()
            });

            alert('고객이 정상적으로 추가되었습니다.');

            location.hash =
                `#/customer/${customer.customerId}`;

        } catch (e) {
            // ACCOUNT_DISABLED 등 세션 처리는 api.js에서 수행
            if (e.code !== 'ACCOUNT_DISABLED') {
                alert(e.message);
            }
        }
    }

    /* ================================================================
     * 4. 고객 상세
     * ================================================================ */

    async function renderCustomer(view, params, alive) {
        const id = Number(params.id);

        const [cust, myLogs] = await Promise.all([
            api.getCustomer(id),
            api.getMyAccessLogs(30)
        ]);

        if (!alive()) return;

        app.setTitle(`고객 #${id}`, '');

        const crumb = $('#crumb');

        if (crumb) {
            crumb.innerHTML = `
                <a href="#/search">고객 조회</a>
                / 고객번호 ${cust.customerId}
            `;
        }

        function renderLogRows(logs) {
            const mine = logs.filter((log) => Number(log.customerId) === id);
            return { count: mine.length, rows: mine.slice(0, 8) };
        }

        const initialLogs = renderLogRows(myLogs);

        view.innerHTML = `
            <section class="who">
                <span class="who__name" data-customer-name>
                    ${esc(cust.name)}
                </span>

                <dl>
                    <div>
                        <dt>고객번호</dt>
                        <dd>${cust.customerId}</dd>
                    </div>

                    <div>
                        <dt>이름</dt>
                        <dd data-customer-name>${esc(cust.name)}</dd>
                    </div>

                    <div>
                        <dt>전화번호</dt>
                        <dd class="mono" id="detailPhone">
                            ${esc(cust.phone || '-')}
                        </dd>
                    </div>

                    <div>
                        <dt>생년월일</dt>
                        <dd id="detailBirth">
                            ${esc(cust.birthDate || '-')}
                        </dd>
                    </div>
                </dl>
            </section>

            <section class="panel">
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">
                            고객 기본정보
                        </h2>

                        <p class="panel__desc">
                            개인정보는 기본적으로 마스킹됩니다.
                            원문 조회 시 처리 사유가 기록됩니다.
                        </p>
                    </div>
                </div>

                <div class="panel__body">
                    <dl class="kv">
                        <dt>이름</dt>
                        <dd data-customer-name>${esc(cust.name)}</dd>

                        <dt>전화번호</dt>
                        <dd id="infoPhone">
                            ${esc(cust.phone || '-')}
                        </dd>

                        <dt>생년월일</dt>
                        <dd id="infoBirth">
                            ${esc(cust.birthDate || '-')}
                        </dd>
                    </dl>

                    <p
                        class="muted"
                        id="revealStatus"
                        style="margin-top:12px"
                    >
                        개인정보가 마스킹된 상태입니다.
                    </p>

                    <div
                        class="btn-row"
                        style="margin-top:16px;flex-wrap:wrap"
                    >
                        <button
                            class="btn btn--primary"
                            id="btnView"
                        >
                            원문 조회
                        </button>

                        <button
                            class="btn btn--ghost"
                            id="btnEdit"
                        >
                            고객 수정
                        </button>

                        <button
                            class="btn btn--ghost"
                            id="btnDownload"
                        >
                            CSV 다운로드
                        </button>

                        <button
                            class="btn btn--ghost"
                            id="btnDelete"
                        >
                            고객 삭제
                        </button>
                    </div>
                </div>
            </section>

            <section class="panel">
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">
                            이 고객에 대한 내 접근 기록
                        </h2>

                        <p class="panel__desc" id="customerLogCount">
                            최근 30일 ${initialLogs.count}건 · 최신 8건 표시
                        </p>
                    </div>
                </div>

                <div class="panel__body--flush table-wrap" id="customerLogRows">
                    ${logTable(initialLogs)}
                </div>
            </section>
        `;

        function logTable(logs) {
            return logs.rows.length ? `
                        <table class="table">
                            <thead>
                                <tr>
                                    <th>시각</th>
                                    <th>처리</th>
                                    <th>사유</th>
                                </tr>
                            </thead>

                            <tbody>
                                ${logs.rows.map((l) => `
                                    <tr class="${
                                        (l.simulatedOffHours || isOffHours(l.accessedAt))
                                            ? 'is-night'
                                            : ''
                                    }">
                                        <td>
                                            ${dateTimeValue(l.accessedAt)}
                                            ${(l.simulatedOffHours || isOffHours(l.accessedAt))
                                                ? badge.offHours()
                                                : ''}
                                        </td>

                                        <td>
                                            ${actionBadge(l.actionType)}
                                            ${l.blocked
                                                ? '<span class="tag">차단</span>'
                                                : ''}
                                        </td>

                                        <td>
                                            ${esc(l.accessReason || '-')}
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    ` : empty(
                        '이 고객에 대한 접근 기록이 없습니다'
                    );
        }

        async function refreshCustomerLogs() {
            try {
                const logs = renderLogRows(await api.getMyAccessLogs(30));
                if (!alive()) return;
                $('#customerLogCount', view).textContent = `최근 30일 ${logs.count}건 · 최신 8건 표시`;
                $('#customerLogRows', view).innerHTML = logTable(logs);
            } catch (error) {
                if (alive() && error.code !== 'ACCOUNT_DISABLED') {
                    $('#customerLogCount', view).textContent = '접근 기록을 새로고침하지 못했습니다.';
                }
            }
        }

        let revealTimer = null;
        let revealed = null;
        let revealedUntil = 0;
        let revealRequest = null;

        function maskAgain() {
            revealed = null;
            revealedUntil = 0;
            if (revealTimer) {
                clearTimeout(revealTimer);
                revealTimer = null;
            }

            if (!alive()) return;
            $$('[data-customer-name]', view).forEach((element) => {
                element.textContent = cust.name;
            });

            const phone = $('#infoPhone', view);
            const birth = $('#infoBirth', view);
            const detailPhone = $('#detailPhone', view);
            const detailBirth = $('#detailBirth', view);
            const status = $('#revealStatus', view);

            if (phone) phone.textContent = cust.phone || '-';
            if (birth) birth.textContent = cust.birthDate || '-';

            if (detailPhone) {
                detailPhone.textContent = cust.phone || '-';
            }

            if (detailBirth) {
                detailBirth.textContent = cust.birthDate || '-';
            }

            if (status) {
                status.textContent =
                    '개인정보가 마스킹된 상태입니다.';
            }
        }

        async function revealCustomer(reason) {
            const data = await api.viewCustomer(id, reason);

            if (!alive()) return null;

            $$('[data-customer-name]', view).forEach((element) => {
                element.textContent = data.name;
            });

            $('#infoPhone', view).textContent = data.phone || '-';
            $('#infoBirth', view).textContent = data.birthDate;

            $('#detailPhone', view).textContent = data.phone || '-';
            $('#detailBirth', view).textContent = data.birthDate;

            if (revealTimer) clearTimeout(revealTimer);

            const seconds = Number(data.revealSeconds) || 30;

            $('#revealStatus', view).textContent =
                `원문 표시 중 (${seconds}초 후 자동 마스킹)`;

            revealed = data;
            revealedUntil = Date.now() + seconds * 1000;
            revealTimer = setTimeout(maskAgain, seconds * 1000);
            void refreshCustomerLogs();

            return data;
        }

        function startReveal(reason) {
            if (!revealRequest) {
                revealRequest = revealCustomer(reason).finally(() => {
                    revealRequest = null;
                });
            }
            return revealRequest;
        }

        function askReason(message) {
            const reason = prompt(
                `${message}\n처리 사유를 5자 이상 입력하세요.`
            );

            if (reason === null) return null;

            if (reason.trim().length < 5) {
                alert('처리 사유는 5자 이상 입력해야 합니다.');
                return null;
            }

            return reason.trim();
        }

        function showError(e) {
            // 계정 차단 시 로그인 화면 이동은 api.js에서 처리
            if (e.code !== 'ACCOUNT_DISABLED') {
                alert(e.message || '요청 처리 중 오류가 발생했습니다.');
            }
        }

        /* ============================================================
         * 1. 원문 조회 버튼
         * ============================================================ */

        $('#btnView', view).addEventListener(
            'click',
            async () => {
                if (revealRequest) return;
                const reason = askReason('고객 원문 조회');

                if (!reason) return;

                try {
                    await startReveal(reason);
                } catch (e) {
                    maskAgain();
                    showError(e);
                }
            }
        );

        /* ============================================================
         * 2. 고객 수정 버튼
         * ============================================================ */

        $('#btnEdit', view).addEventListener(
            'click',
            async () => {
                let original = Date.now() < revealedUntil ? revealed : null;
                if (revealRequest) {
                    try {
                        original = await revealRequest;
                    } catch {
                        // The button that started the original request shows the error.
                        return;
                    }
                    if (!original || !alive()) return;
                }
                if (!original) {
                    const viewReason = askReason('수정을 위한 고객 원문 조회');
                    if (!viewReason) return;
                    try {
                        original = await startReveal(viewReason);
                    } catch (e) {
                        maskAgain();
                        showError(e);
                        return;
                    }
                }

                if (!original || !alive()) return;

                const name = prompt(
                    '수정할 고객 이름',
                    original.name
                );

                if (name === null) return;

                const phone = prompt(
                    '수정할 전화번호 (010-0000-0000)',
                    original.phone || ''
                );

                if (phone === null) return;

                const birthDate = prompt(
                    '수정할 생년월일 (YYYY-MM-DD)',
                    original.birthDate
                );

                if (birthDate === null) return;

                const editReason = askReason('고객정보 수정');

                if (!editReason) return;

                if (!confirm(
                    `${original.name} 고객의 정보를 수정하시겠습니까?`
                )) {
                    return;
                }

                try {
                    const result = await api.updateCustomer(id, {
                        name: name.trim(),
                        phone: phone.trim(),
                        birthDate: birthDate.trim(),
                        reason: editReason
                    });

                    maskAgain();
                    alert(result?.changedFields?.length === 0 ? '변경된 항목이 없습니다.' : '고객정보가 수정되었습니다.');

                    // 동일 해시로 이동하면 재렌더링되지 않을 수 있으므로
                    // 상세 화면을 직접 다시 불러옴
                    if (alive()) {
                        await renderCustomer(view, params, alive);
                    }
                } catch (e) {
                    maskAgain();
                    showError(e);
                }
            }
        );

        /* ============================================================
         * 3. 고객 다운로드 버튼
         * ============================================================ */

        $('#btnDownload', view).addEventListener(
            'click',
            async () => {
                const reason = askReason(
                    '고객정보 CSV 다운로드'
                );

                if (!reason) return;

                if (!confirm(
                    `고객번호 ${id}의 개인정보를 다운로드하시겠습니까?`
                )) {
                    return;
                }

                try {
                    const result = await api.downloadCustomer(
                        id,
                        reason
                    );

                    if (!alive()) return;

                    const blob = new Blob(
                        ['\uFEFF' + result.content],
                        {
                            type:
                                result.mimeType ||
                                'text/csv;charset=utf-8'
                        }
                    );

                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');

                    a.href = url;
                    a.download =
                        result.fileName ||
                        `customer_${id}.csv`;

                    document.body.appendChild(a);
                    a.click();
                    a.remove();

                    setTimeout(() => {
                        URL.revokeObjectURL(url);
                    }, 1000);

                    void refreshCustomerLogs();
                    alert('고객정보 다운로드가 완료되었습니다.');
                } catch (e) {
                    showError(e);
                }
            }
        );

        /* ============================================================
         * 4. 고객 삭제 버튼
         * ============================================================ */

        $('#btnDelete', view).addEventListener(
            'click',
            async () => {
                const reason = askReason('고객정보 삭제');

                if (!reason) return;

                if (!confirm(
                    `고객번호 ${id}을(를) 삭제하시겠습니까?\n` +
                    '삭제한 고객은 직원 화면에서 조회할 수 없습니다.'
                )) {
                    return;
                }

                try {
                    await api.deleteCustomer(id, reason);

                    maskAgain();

                    alert('고객정보가 삭제되었습니다.');

                    location.hash = '#/search';
                } catch (e) {
                    showError(e);
                }
            }
        );
    }

    /* ================================================================
     * 5. 내 접근 기록
     * ================================================================ */

    async function renderLogs(view, params, alive) {
        app.setTitle(
            '내 접근 기록',
            '내가 처리한 고객정보 접근 내역'
        );

        const state = {
            days: Number(params.days) || 7,
            action: params.action || ''
        };

        view.innerHTML = `
            <section class="panel">
                <div class="panel__head">
                    <div class="filters">

                        <label class="field">
                            <span class="field__label">
                                기간
                            </span>

                            <select
                                class="input"
                                id="fDays"
                            >
                                <option value="1">오늘</option>
                                <option value="7">최근 7일</option>
                                <option value="14">최근 14일</option>
                                <option value="30">최근 30일</option>
                            </select>
                        </label>

                        <label class="field">
                            <span class="field__label">
                                처리 유형
                            </span>

                            <select
                                class="input"
                                id="fAction"
                            >
                                <option value="">전체</option>
                                <option value="CREATE">추가</option>
                                <option value="VIEW">열람</option>
                                <option value="EDIT">수정</option>
                                <option value="DOWNLOAD">
                                    다운로드
                                </option>
                                <option value="DELETE">삭제</option>
                            </select>
                        </label>
                    </div>

                    <p
                        class="panel__desc"
                        id="logCount"
                    ></p>
                </div>

                <div
                    class="panel__body--flush table-wrap"
                    id="logTable"
                >
                    ${window.UI.loading()}
                </div>
            </section>
        `;

        $('#fDays', view).value = String(state.days);
        $('#fAction', view).value = state.action;

        const all = await api.getMyAccessLogs(30);

        if (!alive()) return;

        function draw() {
            const since = new Date();

            since.setHours(0, 0, 0, 0);
            since.setDate(
                since.getDate() - (state.days - 1)
            );

            const list = all.filter((l) => {
                const inPeriod =
                    new Date(l.accessedAt) >= since;

                const matchesAction =
                    !state.action ||
                    l.actionType === state.action;

                return inPeriod && matchesAction;
            });

            $('#logCount', view).textContent =
                `${list.length}건`;

            $('#logTable', view).innerHTML =
                list.length ? `
                    <table class="table">
                        <thead>
                            <tr>
                                <th>시각</th>
                                <th>고객</th>
                                <th>처리</th>
                                <th>사유</th>
                                <th>상태</th>
                            </tr>
                        </thead>

                        <tbody>
                            ${list.map((l) => `
                                <tr class="${
                                    (l.simulatedOffHours || isOffHours(l.accessedAt)) || l.blocked
                                        ? 'is-night'
                                        : ''
                                }">
                                    <td>
                                        ${dateTimeValue(l.accessedAt)}

                                        ${(l.simulatedOffHours || isOffHours(l.accessedAt))
                                            ? badge.offHours()
                                            : ''}
                                    </td>

                                    <td>
                                        ${l.customerId == null || l.deleted
                                            ? `${esc(l.customerName)}${l.deleted ? ' (삭제됨)' : ''}`
                                            : `<a href="#/customer/${l.customerId}">${esc(l.customerName)}</a>`}
                                    </td>

                                    <td>
                                        ${actionBadge(l.actionType)}
                                    </td>

                                    <td
                                        class="ellipsis"
                                        title="${esc(l.accessReason || '')}"
                                    >
                                        ${esc(l.accessReason || '-')}
                                    </td>

                                    <td>
                                        ${l.blocked
                                            ? '<span class="tag">차단</span>'
                                            : '<span class="tag">정상</span>'}
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                ` : empty(
                    '해당 기간에 기록이 없습니다'
                );
        }

        draw();

        $('#fDays', view).addEventListener(
            'change',
            (e) => {
                state.days = Number(e.target.value);
                draw();
            }
        );

        $('#fAction', view).addEventListener(
            'change',
            (e) => {
                state.action = e.target.value;
                draw();
            }
        );
    }

})();
