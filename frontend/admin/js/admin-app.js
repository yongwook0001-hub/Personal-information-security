
/**
 * ============================================================
 * 관리자 포털
 * ============================================================
 * #/dashboard  관제 현황
 * #/anomalies  이상 탐지
 * #/logs       전체 접근 기록
 * #/users      직원 관리
 * #/audits     감사 기록
 * #/customers  고객별 조회
 *
 * 고객 단위 개인정보 관리 시스템
 * ============================================================
 */

(function () {
    'use strict';

    const {
        esc, $, $$, fmt, badge, modal, toast,
        isOffHours, empty, loading, ICON
    } = window.UI;

    const api = window.api;

    /* ============================================================
     * 이상 탐지 규칙
     * ============================================================ */

    const FLAG_LABELS = {
        excessive_access: '일일 과다 접근',
        abnormal_time: '업무시간 외 접근',
        rapid_access: '단시간 연속 조회',
        bulk_download: '대량 다운로드',
        mass_deletion: '반복 고객 삭제'
    };

    const ACTION_LABELS = {
        CREATE: '추가',
        VIEW: '열람',
        EDIT: '수정',
        DELETE: '삭제',
        DOWNLOAD: '다운로드'
    };

    function actionBadge(action) {
        if (action === 'CREATE') {
            return '<span class="tag">추가</span>';
        }

        return badge.action(action);
    }

    /* ============================================================
     * 관리자 앱 생성
     * ============================================================ */

    const app = window.UI.createApp({
        role: 'ADMIN',
        loginPage: 'login.html',
        brand: '관리자 포털',
        defaultRoute: 'dashboard',

        nav: [
            {
                hash: '#/dashboard',
                label: '관제 현황',
                icon: ICON.chart
            },
            {
                hash: '#/anomalies',
                label: '이상 탐지',
                icon: ICON.alert,
                badgeKey: 'flagged'
            },
            {
                hash: '#/logs',
                label: '접근 기록',
                icon: ICON.list
            },
            {
                hash: '#/users',
                label: '직원 관리',
                icon: ICON.users
            },
            {
                hash: '#/audits',
                label: '감사 기록',
                icon: ICON.file
            },
            {
                hash: '#/customers',
                label: '고객별 조회',
                icon: ICON.person,
                match: ['#/customer/']
            }
        ],

        routes: {
            'dashboard': renderDashboard,
            'anomalies': renderAnomalies,
            'logs': renderLogs,
            'users': renderUsers,
            'audits': renderAudits,
            'customers': renderCustomers,
            'customer/:id': renderCustomerDetail
        }
    });

    if (!app) return;

    /* ============================================================
     * 사이드바 이상 탐지 배지
     * ============================================================ */

    async function refreshBadges() {
        try {
            const stats = await api.getAdminStats(7);

            app.setBadge(
                'flagged',
                stats.flaggedUsers || 0
            );
        } catch (e) {
            console.error(
                '관리자 통계 조회 실패:',
                e
            );
        }
    }

    refreshBadges();

    /* ============================================================
     * 직원 권한 해제 / 복구 모달
     * ============================================================ */

    function toggleAccessModal(user, onDone) {
        if (!user) return;

        const deactivate = user.isActive;

        modal({
            title: deactivate
                ? `${user.name} 권한 해제`
                : `${user.name} 권한 복구`,

            body: `
                <dl class="kv">
                    <dt>직원</dt>
                    <dd>
                        ${esc(user.name)}
                        (${esc(user.username)})
                    </dd>


                    <dt>현재 상태</dt>
                    <dd>
                        ${badge.active(user.isActive)}
                    </dd>
                </dl>

                <p>
                    ${deactivate
                        ? '권한을 해제하면 해당 직원은 로그인하거나 고객정보를 처리할 수 없습니다.'
                        : '권한을 복구하면 해당 직원은 다시 로그인하고 고객정보를 처리할 수 있습니다.'
                    }
                </p>

                <p class="muted">
                    처리 결과는 감사 기록에 자동으로 저장됩니다.
                </p>

                <label class="field">
                    <span class="field__label">
                        처리 사유
                    </span>

                    <textarea
                        class="input"
                        name="reason"
                        required
                        placeholder="${deactivate
                            ? '예: 이상 접근 탐지에 따른 권한 해제'
                            : '예: 소명 확인 완료 및 업무 복귀 승인'
                        }"
                    ></textarea>
                </label>
            `,

            confirmText: deactivate
                ? '권한 해제'
                : '권한 복구',

            danger: deactivate,

            onConfirm: async (form) => {
                const reason = form.reason.value.trim();

                if (reason.length < 5) {
                    throw new Error(
                        '처리 사유를 5자 이상 입력하세요.'
                    );
                }

                if (deactivate) {
                    await api.deactivateUser(
                        user.userId,
                        reason
                    );
                } else {
                    await api.activateUser(
                        user.userId,
                        reason
                    );
                }

                toast(
                    deactivate
                        ? `${user.name}의 권한을 해제했습니다.`
                        : `${user.name}의 권한을 복구했습니다.`,
                    'success'
                );

                await refreshBadges();

                if (onDone) {
                    onDone();
                }
            }
        });
    }

    /* ============================================================
     * 공통 접근 기록 테이블
     * ============================================================ */

    function logTable(list, opts) {
        const o = opts || {};

        return `
            <table class="table">
                <thead>
                    <tr>
                        <th>시각</th>

                        ${o.hideUser ? '' : '<th>직원</th>'}

                        ${o.hideCustomer ? '' : '<th>고객</th>'}

                        <th>처리 유형</th>
                        <th>처리 사유</th>
                        <th>처리 상태</th>
                    </tr>
                </thead>

                <tbody>
                    ${list.map((l) => {
                        const night = (l.simulatedOffHours || isOffHours(l.accessedAt));
                        const blocked = Boolean(l.blocked);

                        return `
                            <tr class="${
                                night || blocked ? 'is-night' : ''
                            }">
                                <td>
                                    <span class="cell-main">
                                        ${fmt.dateTime(l.accessedAt)}
                                    </span>

                                    ${night
                                        ? badge.offHours()
                                        : ''}
                                </td>

                                ${o.hideUser ? '' : `
                                    <td>
                                        <a href="#/logs?userId=${l.userId}">
                                            ${esc(l.userName || '-')}
                                        </a>
                                        ${l.approvedByName ? `<span class="cell-sub">승인 · ${esc(l.approvedByName)}</span>` : ''}
                                    </td>
                                `}

                                ${o.hideCustomer ? '' : `
                                    <td>
                                        ${l.customerId == null
                                            ? '신규 고객'
                                            : `<a href="#/customer/${l.customerId}">${esc(l.customerName || '-')}</a>`}
                                    </td>
                                `}

                                <td>
                                    ${actionBadge(l.actionType)}
                                    ${l.changedFields ? `<span class="cell-sub">변경 항목 · ${esc(l.changedFields)}</span>` : ''}
                                </td>

                                <td
                                    class="ellipsis"
                                    title="${esc(l.accessReason || '')}"
                                >
                                    ${esc(l.accessReason || '-')}
                                </td>

                                <td>
                                    ${blocked
                                        ? '<span class="tag tag--night">차단</span>'
                                        : '<span class="tag">정상</span>'
                                    }
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        `;
    }

    /* ============================================================
     * 1. 관제 대시보드
     * ============================================================ */

    async function renderDashboard(view, params, alive) {
        app.setTitle(
            '관제 현황',
            `${fmt.date(new Date())} 기준, 최근 14일`
        );

        const [stats, users] = await Promise.all([api.getAdminStats(14), api.getUsers()]);

        if (!alive()) return;

        const today = stats.today || {};

        const employees = users.filter(
            (u) => u.role === 'EMPLOYEE'
        );

        const inactiveEmployees = employees.filter(
            (u) => !u.isActive
        );

        const pendingCount = stats.flaggedUsers || 0;
        app.setBadge('flagged', pendingCount);

        const recentHighRisk = stats.recentHighRisk || [];

        view.innerHTML = `
            ${pendingCount ? `
                <div
                    class="notice notice--alert"
                    role="note"
                >
                    <span>
                        <b>
                            이상 징후가 감지된 직원
                            ${pendingCount}건
                        </b>
                        이 있습니다.
                        최근 7일 기준입니다.
                    </span>

                    <a
                        class="btn btn--danger btn--sm"
                        href="#/anomalies"
                    >
                        이상 탐지 보기
                    </a>
                </div>
            ` : ''}

            <section
                class="tiles"
                aria-label="오늘의 관제 지표"
            >
                <a
                    class="tile"
                    href="#/logs?from=${window.UI.dateInputValue(0)}"
                >
                    <p class="tile__label">
                        오늘 개인정보 처리
                    </p>

                    <p class="tile__value">
                        ${fmt.num(today.total || 0)}
                        <small>건</small>
                    </p>

                    <p class="tile__sub">
                        최근 14일
                        ${fmt.num(stats.periodTotal || 0)}건
                    </p>
                </a>

                <a
                    class="tile"
                    href="#/anomalies"
                >
                    <p class="tile__label">
                        이상 탐지 직원
                    </p>

                    <p class="tile__value">
                        ${pendingCount}
                        <small>명</small>
                    </p>

                    <p class="tile__sub">
                        최근 7일 탐지 결과
                    </p>
                </a>

                <a
                    class="tile ${
                        today.offHours ? 'tile--night' : ''
                    }"
                    href="#/logs?offHours=true&from=${window.UI.dateInputValue(0)}"
                >
                    <p class="tile__label">
                        업무시간 외 접근
                    </p>

                    <p class="tile__value">
                        ${fmt.num(today.offHours || 0)}
                        <small>건</small>
                    </p>

                    <p class="tile__sub">
                        오늘 야간·주말 접근
                    </p>
                </a>

                <a
                    class="tile ${
                        today.downloads ? 'tile--warn' : ''
                    }"
                    href="#/logs?action=DOWNLOAD"
                >
                    <p class="tile__label">
                        고객정보 다운로드
                    </p>

                    <p class="tile__value">
                        ${fmt.num(today.downloads || 0)}
                        <small>건</small>
                    </p>

                    <p class="tile__sub">
                        오늘 다운로드 처리
                    </p>
                </a>

                <a
                    class="tile ${
                        inactiveEmployees.length ? 'tile--warn' : ''
                    }"
                    href="#/users"
                >
                    <p class="tile__label">
                        권한 차단 직원
                    </p>

                    <p class="tile__value">
                        ${inactiveEmployees.length}
                        <small>명</small>
                    </p>

                    <p class="tile__sub">
                        현재 비활성 직원
                    </p>
                </a>

                <a
                    class="tile"
                    href="#/users"
                >
                    <p class="tile__label">
                        활성 직원
                    </p>

                    <p class="tile__value">
                        ${employees.length - inactiveEmployees.length}
                        <small>명</small>
                    </p>

                    <p class="tile__sub">
                        전체 직원 ${employees.length}명
                    </p>
                </a>
            </section>

            <div class="grid grid--2">
                <section class="panel">
                    <div class="panel__head">
                        <div>
                            <h2 class="panel__title">
                                일별 개인정보 처리 건수
                            </h2>

                            <p class="panel__desc">
                                최근 14일 접근 기록
                            </p>
                        </div>
                    </div>

                    <div class="panel__body">
                        <div
                            class="chart"
                            id="dailyChart"
                        ></div>
                    </div>
                </section>

                <section class="panel">
                    <div class="panel__head">
                        <div>
                            <h2 class="panel__title">
                                시간대별 접근 건수
                            </h2>

                            <p class="panel__desc">
                                최근 14일 합계.
                                빗금 구간은 업무시간 외입니다.
                            </p>
                        </div>
                    </div>

                    <div class="panel__body">
                        <div
                            class="chart"
                            id="hourlyChart"
                        ></div>
                    </div>
                </section>
            </div>

            <div class="grid grid--2">
                <section class="panel">
                    <div class="panel__head">
                        <div>
                            <h2 class="panel__title">
                                처리 유형별 현황
                            </h2>

                            <p class="panel__desc">
                                고객정보 추가·열람·수정·삭제·다운로드
                            </p>
                        </div>
                    </div>

                    <div
                        class="panel__body"
                        id="actionBars"
                    ></div>
                </section>

                <section class="panel">
                    <div class="panel__head">
                        <div>
                            <h2 class="panel__title">
                                직원별 접근 순위
                            </h2>

                            <p class="panel__desc">
                                최근 14일 개인정보 처리 건수
                            </p>
                        </div>
                    </div>

                    <div
                        class="panel__body"
                        id="userBars"
                    ></div>
                </section>
            </div>

            <section class="panel">
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">
                            확인이 필요한 최근 접근
                        </h2>

                        <p class="panel__desc">
                            업무시간 외 접근, 다운로드,
                            차단된 처리 기록
                        </p>
                    </div>

                    <a
                        class="btn btn--ghost btn--sm"
                        href="#/logs"
                    >
                        전체 기록 보기
                    </a>
                </div>

                <div class="panel__body--flush table-wrap">
                    ${recentHighRisk.length
                        ? logTable(recentHighRisk)
                        : empty('확인이 필요한 기록이 없습니다')
                    }
                </div>
            </section>
        `;

        /* ========================================================
         * 일별 접근 차트
         * ======================================================== */

        const todayKey = window.UI.dateInputValue(0);
        const daily = stats.daily || [];

        window.UI.barChart(
            $('#dailyChart', view),
            {
                ariaLabel: '최근 14일 일별 처리 건수',

                data: daily.map((d) => ({
                    label: d.date.slice(5).replace('-', '/'),
                    value: d.count,

                    tip: `
                        <b>${d.date}</b>
                        ${d.count}건
                        (업무시간 외 ${d.offHours || 0}건)
                    `
                })),

                accent: (i) =>
                    daily[i].date === todayKey,

                labelEvery: 2
            }
        );

        /* ========================================================
         * 시간대별 접근 차트
         * ======================================================== */

        const CFG = window.APP_CONFIG;
        const hourly = stats.hourly || [];

        window.UI.barChart(
            $('#hourlyChart', view),
            {
                ariaLabel: '시간대별 처리 건수',

                data: hourly.map((count, hour) => ({
                    label: String(hour),
                    value: count,

                    tip: `
                        <b>${hour}시</b>
                        ${count}건
                    `
                })),

                shade: (hour) =>
                    hour < CFG.WORK_HOUR_START ||
                    hour >= CFG.WORK_HOUR_END,

                shadeLabel: '업무시간 외',
                labelEvery: 3
            }
        );

        /* ========================================================
         * 처리 유형별 차트
         * ======================================================== */

        const actionTypes = [
            'CREATE',
            'VIEW',
            'EDIT',
            'DELETE',
            'DOWNLOAD'
        ];

        // 처리 유형별 통계가 없으면 접근 기록에서 직접 집계
        let actionCounts = stats.actionBreakdown;

        if (!actionCounts) {
            actionCounts = {
                CREATE: 0,
                VIEW: 0,
                EDIT: 0,
                DELETE: 0,
                DOWNLOAD: 0
            };

            const result = await api.getAccessLogs({
                page: 0,
                size: 10000,
                from: window.UI.dateInputValue(13)
            });

            if (!alive()) return;

            const logs = result.content || [];

            logs.forEach((log) => {
                const action = log.actionType;

                if (actionCounts[action] !== undefined) {
                    actionCounts[action]++;
                }
            });
        }
        window.UI.hBars(
            $('#actionBars', view),

            actionTypes.map((action) => ({
                label: ACTION_LABELS[action],
                value: Number(actionCounts[action] || 0)
            })),

            { unit: '건' }
        );

        /* ========================================================
         * 직원별 접근 순위
         * ======================================================== */

        window.UI.hBars(
            $('#userBars', view),

            (stats.topUsers || []).map((u) => ({
                label: u.name,
                value: u.count,
                onclick: `#/logs?userId=${u.userId}`
            }))
        );
    }

    /* ============================================================
     * 2. 이상 탐지
     * ============================================================ */

    async function renderAnomalies(view, params, alive) {
        app.setTitle('이상 탐지', '자동 차단된 요청 검토');
        if (window.APP_CONFIG.USE_MOCK) {
            view.innerHTML = empty('요청 검토는 DB 연결 모드에서 사용할 수 있습니다.');
            return;
        }

        const [requests, demo] = await Promise.all([api.getBlockedRequests(), api.getOffHoursDemo()]);
        if (!alive()) return;
        app.setBadge('flagged', requests.length);
        view.innerHTML = `
            <section class="panel">
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">업무시간</h2>
                        <p class="panel__desc">${demo.enabled
                            ? 'OFF · 직원 요청을 업무시간 외 접근으로 처리합니다.'
                            : 'ON · 실제 업무시간표를 적용합니다 (평일 07:00~22:00).'}</p>
                    </div>
                    <button id="offHoursDemo" class="btn btn--${demo.enabled ? 'danger' : 'ghost'}"
                        aria-label="업무시간" aria-pressed="${!demo.enabled}">${demo.enabled ? 'OFF' : 'ON'}</button>
                </div>
            </section>
            <section class="panel">
                <div class="panel__head">
                    <h2 class="panel__title">이상 징후 직원 · 미검토 ${requests.length}건</h2>
                </div>
                <div class="panel__body--flush table-wrap">
                    ${requests.length ? `<table class="table">
                        <thead><tr><th>직원</th><th>고객번호</th><th>요청</th><th>차단 사유</th><th>시각</th><th>검토</th></tr></thead>
                        <tbody>${requests.map((item) => `<tr>
                            <td><a href="#/logs?userId=${item.userId}">${esc(item.userName)}</a></td>
                            <td>${esc(item.customerIds.join(', ') || '신규 고객')}</td>
                            <td>${esc(ACTION_LABELS[item.action])}<span class="cell-sub">${esc(item.reason)}</span></td>
                            <td>${esc(item.rule)}</td><td>${fmt.dateTime(item.createdAt)}</td>
                            <td><div class="btn-row">
                                <button type="button" class="btn btn--primary btn--sm" data-review="${item.id}" data-approve="true">권한 복구 및 요청 실행</button>
                                <button type="button" class="btn btn--ghost btn--sm" data-review="${item.id}" data-approve="false">차단 유지</button>
                            </div></td>
                        </tr>`).join('')}</tbody>
                    </table>` : empty('검토할 요청이 없습니다.') }
                </div>
            </section>`;

        $('#offHoursDemo', view).addEventListener('click', async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
                await api.setOffHoursDemo(!demo.enabled);
                if (alive()) app.rerender();
            } catch (error) {
                toast(error.message, 'error');
                button.disabled = false;
            }
        });

        $$('[data-review]', view).forEach((button) => button.addEventListener('click', () => {
            const item = requests.find((request) => request.id === Number(button.dataset.review));
            const approve = button.dataset.approve === 'true';
            const label = approve ? '권한 복구 및 요청 실행' : '차단 유지';
            modal({
                title: label,
                confirmText: label,
                danger: !approve || item.action === 'DELETE',
                body: `<p>${esc(item.userName)} · ${esc(ACTION_LABELS[item.action])}
                    · ${esc(item.customerIds.join(', ') || '신규 고객')}</p>
                    <p>${approve ? '표시된 요청 한 건을 승인합니다.' : '요청을 실행하지 않고 계정 차단을 유지합니다.'}</p>
                    <label class="field"><span class="field__label">검토 사유 (5자 이상)</span>
                        <textarea name="reason" class="input" maxlength="255"></textarea>
                    </label>`,
                onConfirm: async (form) => {
                    const result = await api.reviewBlockedRequest(item.id, approve, form.elements.reason.value.trim());
                    toast(result.message, result.status === 'FAILED' ? 'error' : 'success');
                    await refreshBadges();
                    if (alive()) app.rerender();
                }
            });
        }));
    }

    async function renderLogs(view, params, alive) {
        app.setTitle(
            '접근 기록',
            '전체 직원의 고객정보 처리 및 차단 기록'
        );

        const users = await api.getUsers();

        if (!alive()) return;

        const filters = {
            userId: params.userId || '',
            customerId: params.customerId || '',
            action: params.action || '',
            from: params.from || '',
            to: params.to || '',
            q: params.q || '',
            offHours: params.offHours || '',
            logIds: params.logIds || '',
            page: Number(params.page) || 0,
            size: 20
        };

        /* ========================================================
         * CSV 내보내기 버튼
         * ======================================================== */

        const actions = app.setActions(`
            <button
                class="btn btn--ghost"
                id="exportBtn"
            >
                CSV 내보내기
            </button>
        `);

        /* ========================================================
         * 검색 필터 UI
         * ======================================================== */

        view.innerHTML = `
            ${filters.logIds ? `
                <div class="notice" role="note">
                    <span>
                        이상 탐지에서 선택한 기록
                        ${filters.logIds.split(',').length}건을
                        조회하고 있습니다.
                    </span>

                    <a
                        class="btn btn--ghost btn--sm"
                        href="#/logs"
                    >
                        전체 기록 보기
                    </a>
                </div>
            ` : ''}

            ${filters.customerId ? `
                <div class="notice" role="note">
                    <span>
                        고객번호 ${esc(filters.customerId)}의
                        접근 기록입니다.
                    </span>

                    <a
                        class="btn btn--ghost btn--sm"
                        href="#/logs"
                    >
                        고객 조건 해제
                    </a>
                </div>
            ` : ''}

            <section class="panel">
                <div class="panel__head">
                    <form
                        class="filters"
                        id="filters"
                    >
                        <label class="field">
                            <span class="field__label">
                                직원
                            </span>

                            <select
                                class="input"
                                name="userId"
                            >
                                <option value="">
                                    전체 직원
                                </option>

                                ${users.map((u) => `
                                    <option value="${u.userId}">
                                        ${esc(u.name)}
                                    </option>
                                `).join('')}
                            </select>
                        </label>

                        <label class="field">
                            <span class="field__label">
                                처리 유형
                            </span>

                            <select
                                class="input"
                                name="action"
                            >
                                <option value="">전체</option>
                                <option value="CREATE">추가</option>
                                <option value="VIEW">열람</option>
                                <option value="EDIT">수정</option>
                                <option value="DELETE">삭제</option>
                                <option value="DOWNLOAD">
                                    다운로드
                                </option>
                            </select>
                        </label>

                        <label class="field">
                            <span class="field__label">
                                시작일
                            </span>

                            <input
                                class="input"
                                type="date"
                                name="from"
                            >
                        </label>

                        <label class="field">
                            <span class="field__label">
                                종료일
                            </span>

                            <input
                                class="input"
                                type="date"
                                name="to"
                            >
                        </label>

                        <label class="field field--grow">
                            <span class="field__label">
                                검색
                            </span>

                            <input
                                class="input"
                                name="q"
                                placeholder="고객명, 처리 사유"
                            >
                        </label>

                        <label class="field">
                            <span class="field__label">
                                시간대
                            </span>

                            <select
                                class="input"
                                name="offHours"
                            >
                                <option value="">전체</option>
                                <option value="true">
                                    업무시간 외
                                </option>
                            </select>
                        </label>
                    </form>
                </div>

                <div
                    class="panel__body--flush table-wrap"
                    id="logBox"
                >
                    ${loading()}
                </div>

                <div
                    class="pager"
                    id="pager"
                ></div>
            </section>
        `;

        /* ========================================================
         * 초기 필터 값 설정
         * ======================================================== */

        const form = $('#filters', view);

        const filterNames = [
            'userId',
            'action',
            'from',
            'to',
            'q',
            'offHours'
        ];

        filterNames.forEach((key) => {
            form.elements.namedItem(key).value = filters[key];
        });

        /* ========================================================
         * URL 필터 동기화
         * ======================================================== */

        function syncUrl() {
            const search = new URLSearchParams();

            Object.entries(filters).forEach(([key, value]) => {
                if (key === 'size') return;

                if (
                    key === 'page' &&
                    Number(value) === 0
                ) {
                    return;
                }

                if (value !== '' && value !== null) {
                    search.set(key, value);
                }
            });

            const query = search.toString();

            history.replaceState(
                null,
                '',
                `#/logs${query ? '?' + query : ''}`
            );
        }

        /* ========================================================
         * 접근 기록 조회
         * ======================================================== */

        async function load() {
            syncUrl();

            const logBox = $('#logBox', view);
            const pager = $('#pager', view);

            logBox.innerHTML = loading();

            try {
                const result = await api.getAccessLogs(filters);

                if (!alive()) return;

                const records = result.content || [];

                logBox.innerHTML = records.length
                    ? logTable(records)
                    : empty(
                        '조건에 맞는 접근 기록이 없습니다',
                        '검색 조건을 변경해 보세요.'
                    );

                const currentPage = Number(result.number) || 0;
                const totalPages = Number(result.totalPages) || 0;

                pager.innerHTML = `
                    <span>
                        총 ${fmt.num(result.totalElements || 0)}건
                    </span>

                    <span class="btn-row">
                        <button
                            class="btn btn--ghost btn--sm"
                            data-page="${currentPage - 1}"
                            ${currentPage <= 0
                                ? 'disabled'
                                : ''}
                        >
                            이전
                        </button>

                        <span style="align-self:center">
                            ${totalPages ? currentPage + 1 : 0}
                            / ${totalPages}
                        </span>

                        <button
                            class="btn btn--ghost btn--sm"
                            data-page="${currentPage + 1}"
                            ${currentPage + 1 >= totalPages
                                ? 'disabled'
                                : ''}
                        >
                            다음
                        </button>
                    </span>
                `;
            } catch (e) {
                if (!alive()) return;

                logBox.innerHTML = empty(
                    '접근 기록 조회 실패',
                    e.message || '데이터를 불러올 수 없습니다.'
                );

                pager.innerHTML = '';
            }
        }

        /* ========================================================
         * 검색 조건 변경
         * ======================================================== */

        function onFilterChange() {
            filterNames.forEach((key) => {
                filters[key] =
                    form.elements.namedItem(key).value.trim();
            });

            filters.page = 0;

            load();
        }

        form.addEventListener(
            'change',
            onFilterChange
        );

        form.elements.namedItem('q').addEventListener(
            'input',
            window.UI.debounce(onFilterChange, 300)
        );

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            onFilterChange();
        });

        /* ========================================================
         * 페이지 이동
         * ======================================================== */

        $('#pager', view).addEventListener(
            'click',
            (e) => {
                const button =
                    e.target.closest('[data-page]');

                if (!button || button.disabled) return;

                filters.page = Number(button.dataset.page);

                load();
            }
        );

        /* ========================================================
         * CSV 내보내기
         * ======================================================== */

        $('#exportBtn', actions).addEventListener(
            'click',
            async () => {
                const {
                    page,
                    size,
                    ...exportFilters
                } = filters;

                try {
                    const rows = await api.exportAccessLogs(
                        exportFilters
                    );

                    const csv = window.UI.toCSV(
                        [
                            '로그ID',
                            '처리시각',
                            '직원명',
                            '직원아이디',
                            '고객번호',
                            '고객명',
                            '처리유형',
                            '처리사유',
                            '변경 항목',
                            '승인 관리자',
                            '업무시간외',
                            '차단여부'
                        ],

                        rows.map((l) => [
                            l.logId,
                            l.accessedAt,
                            l.userName,
                            l.username,
                            l.customerId,
                            l.customerName,
                            ACTION_LABELS[l.actionType] ||
                                l.actionType,
                            l.accessReason,
                            l.changedFields,
                            l.approvedByName,
                            (l.simulatedOffHours || isOffHours(l.accessedAt))
                                ? 'Y'
                                : 'N',
                            l.blocked ? 'Y' : 'N'
                        ])
                    );

                    window.UI.downloadCSV(
                        csv,
                        'customer_access_logs.csv'
                    );

                    toast(
                        '접근 기록 CSV를 내보냈습니다.',
                        'success'
                    );
                } catch (e) {
                    toast(
                        e.message || 'CSV 내보내기에 실패했습니다.',
                        'error'
                    );
                }
            }
        );

        /* ========================================================
         * 최초 조회
         * ======================================================== */

        await load();
    }

    /* ============================================================
     * 4. 직원 관리
     * ============================================================ */

    function addEmployeeModal() {
        modal({
            title: '직원 추가',
            body: `
                <label class="field"><span class="field__label">이름</span>
                    <input class="input" name="name" maxlength="100" required>
                </label>
                <label class="field"><span class="field__label">아이디</span>
                    <input class="input" name="username" pattern="[A-Za-z0-9._\-]{3,50}"
                        title="영문, 숫자, 점, 밑줄, 하이픈 3~50자" autocomplete="off" required>
                </label>
                <label class="field"><span class="field__label">초기 비밀번호 (8자 이상)</span>
                    <input class="input" type="password" name="password" minlength="8"
                        maxlength="72" autocomplete="new-password" required>
                </label>
            `,
            confirmText: '직원 추가',
            onConfirm: async (form) => {
                const { name, username, password } = form.elements;
                await api.addEmployee({
                    name: name.value.trim(), username: username.value.trim(),
                    password: password.value
                });
                toast('직원을 추가했습니다.', 'success');
                app.rerender();
            }
        });
    }

    function removeEmployeeModal(user) {
        modal({
            title: `${user.name} 직원 삭제`,
            body: `
                <p>삭제하면 이 계정으로 로그인할 수 없습니다. 기존 접근 기록과 감사 이력은 보존됩니다.</p>
                <label class="field"><span class="field__label">삭제 사유 (5자 이상)</span>
                    <textarea class="input" name="reason" minlength="5" maxlength="255" required></textarea>
                </label>
            `,
            confirmText: '직원 삭제',
            danger: true,
            onConfirm: async (form) => {
                await api.removeEmployee(user.userId, form.elements.reason.value.trim());
                toast('직원을 삭제했습니다.', 'success');
                await refreshBadges();
                app.rerender();
            }
        });
    }

    async function renderUsers(view, params, alive) {
        app.setTitle(
            '직원 관리',
            '직원별 개인정보 처리 권한 및 이상 탐지 현황'
        );

        if (!window.APP_CONFIG.USE_MOCK) {
            const actions = app.setActions('<button class="btn btn--primary" id="addEmployee">+ 직원 추가</button>');
            $('#addEmployee', actions).addEventListener('click', addEmployeeModal);
        }

        const users = await api.getUsers();

        if (!alive()) return;

        const employees = users
            .filter((u) => u.role === 'EMPLOYEE')
            .sort((a, b) => {
                if (a.isActive !== b.isActive) {
                    return a.isActive ? 1 : -1;
                }

                return a.name.localeCompare(b.name, 'ko');
            });

        const admins = users.filter(
            (u) => u.role === 'ADMIN'
        );

        const activeCount = employees.filter(
            (u) => u.isActive
        ).length;

        const inactiveCount =
            employees.length - activeCount;

        /* ========================================================
         * 직원 관리 화면
         * ======================================================== */

        view.innerHTML = `
            <section class="tiles">
                <div class="tile">
                    <p class="tile__label">
                        전체 직원
                    </p>

                    <p class="tile__value">
                        ${employees.length}
                        <small>명</small>
                    </p>

                    <p class="tile__sub">
                        개인정보 처리 담당 직원
                    </p>
                </div>

                <div class="tile">
                    <p class="tile__label">
                        활성 직원
                    </p>

                    <p class="tile__value">
                        ${activeCount}
                        <small>명</small>
                    </p>

                    <p class="tile__sub">
                        현재 접근 권한 보유
                    </p>
                </div>

                <div class="tile ${
                    inactiveCount ? 'tile--warn' : ''
                }">
                    <p class="tile__label">
                        권한 차단 직원
                    </p>

                    <p class="tile__value">
                        ${inactiveCount}
                        <small>명</small>
                    </p>

                    <p class="tile__sub">
                        관리자 검토 필요
                    </p>
                </div>
            </section>

            <section class="panel">
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">
                            개인정보 처리 직원
                        </h2>

                        <p class="panel__desc">
                            권한이 해제된 직원부터 표시합니다.
                        </p>
                    </div>
                </div>

                <div class="panel__body--flush table-wrap">
                    <table class="table">
                        <thead>
                            <tr>
                                <th>직원</th>
                                <th>권한 상태</th>
                                <th class="num">
                                    7일 접근
                                </th>
                                <th>최근 접근</th>
                                <th>관리</th>
                            </tr>
                        </thead>

                        <tbody>
                            ${employees.map((u) => `
                                <tr class="${
                                    u.isActive ? '' : 'is-night'
                                }">
                                    <td>
                                        <span class="cell-main">
                                            ${esc(u.name)}
                                        </span>

                                        <span class="cell-sub">
                                            ${esc(u.username || '')}
                                        </span>

                                    </td>


                                    <td>
                                        ${badge.active(u.isActive)}
                                    </td>


                                    <td class="num">
                                        ${fmt.num(u.accessCount7d || 0)}
                                    </td>

                                    <td>
                                        ${u.lastAccessAt ? `
                                            ${fmt.dateTime(u.lastAccessAt)}

                                            <span class="cell-sub">
                                                ${fmt.relative(
                                                    u.lastAccessAt
                                                )}
                                            </span>
                                        ` : '-'}
                                    </td>

                                    <td>
                                        <div class="btn-row">
                                            <a
                                                class="btn btn--ghost btn--sm"
                                                href="#/logs?userId=${u.userId}"
                                            >
                                                기록
                                            </a>

                                            ${u.isActive ? `
                                                <button
                                                    class="btn btn--ghost btn--sm"
                                                    data-toggle="${u.userId}"
                                                >
                                                    권한 해제
                                                </button>
                                            ` : `
                                                <button
                                                    class="btn btn--primary btn--sm"
                                                    data-toggle="${u.userId}"
                                                >
                                                    권한 복구
                                                </button>
                                            `}
                                            ${window.APP_CONFIG.USE_MOCK ? '' : `
                                                <button class="btn btn--danger btn--sm"
                                                    data-remove-employee="${u.userId}">삭제</button>
                                            `}
                                        </div>
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </section>

            <section class="panel">
                <div class="panel__head">
                    <h2 class="panel__title">
                        총괄 관리자
                    </h2>
                </div>

                <div class="panel__body--flush table-wrap">
                    <table class="table">
                        <thead>
                            <tr>
                                <th>이름</th>
                                <th>아이디</th>
                                <th>상태</th>
                            </tr>
                        </thead>

                        <tbody>
                            ${admins.map((u) => `
                                <tr>
                                    <td class="cell-main">
                                        ${esc(u.name)}
                                    </td>


                                    <td class="mono muted">
                                        ${esc(u.username || '')}
                                    </td>

                                    <td>
                                        ${badge.active(u.isActive)}
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </section>
        `;

        /* ========================================================
         * 권한 해제 / 복구 버튼
         * ======================================================== */

        $$('[data-toggle], [data-remove-employee]', view).forEach((button) => {
            button.addEventListener('click', () => {
                const id = Number(button.dataset.toggle || button.dataset.removeEmployee);
                const user = employees.find((employee) => employee.userId === id);
                if (button.dataset.removeEmployee) {
                    removeEmployeeModal(user);
                } else {
                    toggleAccessModal(user, () => app.rerender());
                }
            });
        });
    }

    /* ============================================================
     * 5. 감사 기록
     * ============================================================ */

    async function renderAudits(view, params, alive) {
        app.setTitle('감사 기록', '자동 차단 및 관리자 조치 이력');
        const audits = await api.getAudits();
        if (!alive()) return;

        const actions = {
            AUTO_BLOCK: '자동 차단',
            APPROVE_AND_EXECUTE: '권한 복구 및 요청 실행',
            KEEP_BLOCKED: '차단 유지',
            EXECUTION_FAILED: '요청 실행 실패',
            ACCESS_RESTORED: '권한 복구',
            ACCESS_SUSPENDED: '권한 해제',
            EMPLOYEE_REMOVED: '직원 삭제',
            LEGACY: '이전 기록'
        };
        view.innerHTML = `
            <section class="panel">
                <div class="panel__body--flush table-wrap">
                    ${audits.length ? `<table class="table">
                        <thead><tr><th>시각</th><th>대상 직원</th><th>조치</th><th>사유</th><th>처리자</th></tr></thead>
                        <tbody>${audits.map((record) => `<tr>
                            <td>${record.auditedAt ? fmt.dateTime(record.auditedAt) : '-'}</td>
                            <td><a href="#/logs?userId=${record.userId}">${esc(record.userName || '-')}</a></td>
                            <td>${esc(actions[record.action] || actions.LEGACY)}</td>
                            <td style="max-width:320px;white-space:pre-line">${esc(record.auditNotes || '-')}</td>
                            <td>${esc(record.auditedByName || '-')}</td>
                        </tr>`).join('')}</tbody>
                    </table>` : empty('감사 기록이 없습니다.')}
                </div>
            </section>`;
    }

    /* ============================================================
     * 6. 고객별 조회
     * ============================================================ */

    async function renderCustomers(view, params, alive) {
        app.setTitle(
            '고객별 조회',
            '고객정보 및 직원별 개인정보 처리 이력 조회'
        );

        view.innerHTML = `
            <section class="panel">
                <div class="panel__head">
                    <label
                        class="field field--grow"
                        style="max-width:360px"
                    >
                        <span class="field__label">
                            고객 검색
                        </span>

                        <input
                            class="input"
                            id="custQ"
                            placeholder="고객번호, 이름 또는 연락처"
                            value="${esc(params.q || '')}"
                        >
                    </label>

                    <label class="field">
                        <span class="field__label">고객 목록 정렬</span>
                        <select class="input" id="customerSort">
                            <option value="number-asc">고객번호 오름차순</option>
                            <option value="number-desc">고객번호 내림차순</option>
                            <option value="name-asc">이름 오름차순</option>
                            <option value="name-desc">이름 내림차순</option>
                        </select>
                    </label>

                    <p class="panel__desc">
                        고객별 최근 7일 접근 건수와
                        처리 직원을 확인할 수 있습니다.
                    </p>
                </div>

                <div
                    class="panel__body--flush table-wrap"
                    id="custBox"
                >
                    ${loading()}
                </div>
            </section>
        `;

        /* ========================================================
         * 고객 목록 조회
         * ======================================================== */

        const box = $('#custBox', view);
        const sortControl = $('#customerSort', view);
        const pageSize = 20;
        let page = 0;
        let results = [];
        let requestId = 0;
        let pending = true;

        function drawCustomers() {
            const [key, order] = sortControl.value.split('-');
            const direction = order === 'asc' ? 1 : -1;
            const sorted = [...results].sort((a, b) => {
                const byNumber = a.customerId - b.customerId;
                return direction * (key === 'name' ? a.name.localeCompare(b.name, 'ko') || byNumber : byNumber);
            });
            const totalPages = Math.ceil(results.length / pageSize);
            const customers = sorted.slice(page * pageSize, (page + 1) * pageSize);
                box.innerHTML = customers.length ? `
                    <table class="table">
                        <thead>
                            <tr>
                                <th>고객</th>
                                <th>연락처</th>
                                <th>생년월일</th>
                                <th class="num">
                                    7일 접근
                                </th>
                                <th class="num">
                                    접근 직원 수
                                </th>
                                <th>최근 접근</th>
                            </tr>
                        </thead>

                        <tbody>
                            ${customers.map((c) => `
                                <tr
                                    class="is-link"
                                    data-id="${c.customerId}"
                                >
                                    <td>
                                        <span class="cell-main">
                                            ${esc(c.name)}
                                        </span>

                                        <span class="cell-sub">
                                            고객번호 ${c.customerId}
                                        </span>
                                    </td>

                                    <td class="mono">
                                        ${esc(c.phone || '-')}
                                    </td>

                                    <td>
                                        ${esc(c.birthDate || '-')}
                                    </td>

                                    <td class="num">
                                        ${fmt.num(c.accessCount7d || 0)}
                                    </td>

                                    <td class="num">
                                        ${fmt.num(c.distinctUsers7d || 0)}
                                    </td>

                                    <td>
                                        ${c.lastAccessAt
                                            ? fmt.relative(c.lastAccessAt)
                                            : '-'}
                                    </td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                ` : empty('검색 결과가 없습니다');

                /* =================================================
                 * 고객 행 클릭 시 상세 화면 이동
                 * ================================================= */

                if (customers.length) {
                    box.insertAdjacentHTML('beforeend', `
                        <div class="panel__body btn-row">
                            <span class="muted">총 ${results.length}명 · ${page * pageSize + 1}–${page * pageSize + customers.length}명 표시</span>
                            <button type="button" class="btn btn--ghost btn--sm" id="customerPrevious" ${page === 0 ? 'disabled' : ''}>이전</button>
                            <span>${page + 1} / ${totalPages}</span>
                            <button type="button" class="btn btn--ghost btn--sm" id="customerNext" ${page + 1 >= totalPages ? 'disabled' : ''}>다음</button>
                        </div>`);
                    $('#customerPrevious', box).addEventListener('click', () => { page--; drawCustomers(); });
                    $('#customerNext', box).addEventListener('click', () => { page++; drawCustomers(); });
                }

                $$('tr.is-link', view).forEach((row) => {
                    row.addEventListener('click', () => {
                        location.hash =
                            `#/customer/${row.dataset.id}`;
                    });
                });

        }

        async function loadCustomers(query) {
            if (!alive()) return;
            const id = ++requestId;
            pending = true;
            page = 0;
            box.innerHTML = loading();
            try {
                const result = await api.getAdminCustomers(query);
                if (!alive() || id !== requestId) return;
                results = Array.isArray(result) ? result : result.content || [];
                pending = false;
                drawCustomers();
            } catch (e) {
                if (!alive()) return;

                box.innerHTML = empty(
                    '고객 목록 조회 실패',
                    e.message || '고객정보를 불러올 수 없습니다.'
                );
            }
        }

        /* ========================================================
         * 고객 검색
         * ======================================================== */

        $('#custQ', view).addEventListener(
            'input',
            window.UI.debounce((e) => {
                loadCustomers(e.target.value.trim());
            }, 250)
        );

        sortControl.addEventListener('change', () => {
            page = 0;
            if (!pending && results.length) drawCustomers();
        });

        await loadCustomers(params.q || '');
    }

    /* ============================================================
     * 7. 고객 상세 접근 이력
     * ============================================================ */

    async function renderCustomerDetail(view, params, alive) {
        const customerId = Number(params.id);

        /* ========================================================
         * 고객정보 및 접근 기록 조회
         * ======================================================== */

        const [customer, result] = await Promise.all([
            api.getAdminCustomer(customerId),

            api.getAccessLogs({
                customerId: customerId,
                page: 0,
                size: 500
            })
        ]);

        if (!alive()) return;

        app.setTitle(
            `${customer.name} 고객 접근 이력`,
            `고객번호 ${customer.customerId}`
        );

        const crumb = $('#crumb');

        if (crumb) {
            crumb.innerHTML = `
                <a href="#/customers">
                    고객별 조회
                </a>
                / 고객번호 ${customer.customerId}
            `;
        }

        const logs = result.content || [];

        /* ========================================================
         * 직원별 접근 기록 집계
         * ======================================================== */

        const byUser = {};

        logs.forEach((log) => {
            const userId = log.userId;

            if (!byUser[userId]) {
                byUser[userId] = {
                    userId: userId,
                    name: log.userName || '-',
                    count: 0,
                    blocked: 0,
                    offHours: 0,
                    lastAccessAt: log.accessedAt
                };
            }

            const item = byUser[userId];

            item.count++;

            if (log.blocked) {
                item.blocked++;
            }

            if (log.simulatedOffHours || isOffHours(log.accessedAt)) {
                item.offHours++;
            }

            if (
                new Date(log.accessedAt) >
                new Date(item.lastAccessAt)
            ) {
                item.lastAccessAt = log.accessedAt;
            }
        });

        const people = Object.values(byUser)
            .sort((a, b) => b.count - a.count);

        const blockedCount = logs.filter(
            (log) => log.blocked
        ).length;

        /* ========================================================
         * 고객 상세 화면
         * ======================================================== */

        view.innerHTML = `
            <section class="who">
                <span class="who__name">
                    ${esc(customer.name)}
                </span>

                <dl>
                    <div>
                        <dt>고객번호</dt>
                        <dd>
                            ${customer.customerId}
                        </dd>
                    </div>

                    <div>
                        <dt>생년월일</dt>
                        <dd>
                            ${esc(customer.birthDate || '-')}
                        </dd>
                    </div>

                    <div>
                        <dt>연락처</dt>
                        <dd class="mono">
                            ${esc(customer.phone || '-')}
                        </dd>
                    </div>

                    <div>
                        <dt>전체 접근</dt>
                        <dd>
                            ${fmt.num(result.totalElements || 0)}건
                        </dd>
                    </div>

                    <div>
                        <dt>접근 직원</dt>
                        <dd>
                            ${people.length}명
                        </dd>
                    </div>

                    <div>
                        <dt>차단된 처리</dt>
                        <dd>
                            ${blockedCount}건
                        </dd>
                    </div>
                </dl>
            </section>

            <section class="panel">
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">
                            고객정보 접근 직원
                        </h2>

                        <p class="panel__desc">
                            해당 고객정보에 접근한
                            직원별 처리 현황입니다.
                        </p>
                    </div>
                </div>

                <div class="panel__body--flush table-wrap">
                    ${people.length ? `
                        <table class="table">
                            <thead>
                                <tr>
                                    <th>직원</th>
                                    <th class="num">
                                        접근 건수
                                    </th>
                                    <th class="num">
                                        업무시간 외
                                    </th>
                                    <th class="num">
                                        차단 건수
                                    </th>
                                    <th>최근 접근</th>
                                    <th>기록</th>
                                </tr>
                            </thead>

                            <tbody>
                                ${people.map((p) => `
                                    <tr>
                                        <td class="cell-main">
                                            ${esc(p.name)}
                                        </td>

                                        <td class="num">
                                            ${p.count}
                                        </td>

                                        <td class="num">
                                            ${p.offHours
                                                ? `<span class="tag tag--night">
                                                    ${p.offHours}
                                                   </span>`
                                                : '0'}
                                        </td>

                                        <td class="num">
                                            ${p.blocked
                                                ? `<span class="tag">
                                                    ${p.blocked}
                                                   </span>`
                                                : '0'}
                                        </td>

                                        <td>
                                            ${fmt.dateTime(
                                                p.lastAccessAt
                                            )}
                                        </td>

                                        <td>
                                            <a
                                                class="btn btn--ghost btn--sm"
                                                href="#/logs?userId=${p.userId}&customerId=${customerId}"
                                            >
                                                기록
                                            </a>
                                        </td>
                                    </tr>
                                `).join('')}
                            </tbody>
                        </table>
                    ` : empty(
                        '접근 기록이 없습니다'
                    )}
                </div>
            </section>

            <section class="panel">
                <div class="panel__head">
                    <div>
                        <h2 class="panel__title">
                            전체 접근 기록
                        </h2>

                        <p class="panel__desc">
                            최근 조회된 최대 500건의
                            고객정보 처리 기록입니다.
                        </p>
                    </div>

                    <a
                        class="btn btn--ghost btn--sm"
                        href="#/logs?customerId=${customerId}"
                    >
                        전체 기록 검색
                    </a>
                </div>

                <div class="panel__body--flush table-wrap">
                    ${logs.length
                        ? logTable(
                            logs,
                            { hideCustomer: true }
                        )
                        : empty(
                            '접근 기록이 없습니다'
                        )
                    }
                </div>
            </section>
        `;
    }

    /* ============================================================
     * 관리자 포털 종료
     * ============================================================ */

})();
