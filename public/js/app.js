const App = (function() {

    const API_BASE = 'http://localhost:3000';
    let isRunning = false;
    let pollingInterval = null;
    let conditionId = null;
    let wearHistoryData = [];
    let batchEventSource = null;

    const REGIME_NAMES = {
        'full_film': '全膜润滑',
        'mixed': '混合润滑',
        'boundary': '边界润滑',
        'dry': '干摩擦'
    };

    const REGIME_COLORS = {
        'full_film': '#4caf50',
        'mixed': '#ffeb3b',
        'boundary': '#ff9800',
        'dry': '#f44336'
    };

    function init() {
        GearRenderer.init();
        setupEventListeners();
        loadHistory();
        startDataPolling();
    }

    function setupEventListeners() {
        const speedSlider = document.getElementById('rotation-speed');
        const speedValue = document.getElementById('rotation-speed-value');
        speedSlider.addEventListener('input', (e) => {
            speedValue.textContent = e.target.value;
        });

        const torqueSlider = document.getElementById('torque');
        const torqueValue = document.getElementById('torque-value');
        torqueSlider.addEventListener('input', (e) => {
            torqueValue.textContent = e.target.value;
        });

        const viscositySlider = document.getElementById('oil-viscosity');
        const viscosityValue = document.getElementById('oil-viscosity-value');
        viscositySlider.addEventListener('input', (e) => {
            viscosityValue.textContent = e.target.value;
        });

        const roughnessSlider = document.getElementById('rms-roughness');
        const roughnessValue = document.getElementById('rms-roughness-value');
        roughnessSlider.addEventListener('input', (e) => {
            roughnessValue.textContent = e.target.value;
        });

        document.getElementById('start-btn').addEventListener('click', startSimulation);
        document.getElementById('stop-btn').addEventListener('click', stopSimulation);
        document.getElementById('reset-btn').addEventListener('click', resetSimulation);
        document.getElementById('save-btn').addEventListener('click', saveSnapshot);
        document.getElementById('batch-btn').addEventListener('click', startBatchSimulation);
        document.getElementById('export-btn').addEventListener('click', exportCSV);

        ['show-pressure', 'show-wear', 'show-oil', 'show-regime'].forEach(id => {
            const checkbox = document.getElementById(id);
            if (checkbox) {
                checkbox.addEventListener('change', (e) => {
                    if (GearRenderer.updateViewOption) {
                        GearRenderer.updateViewOption(id.replace('show-', ''), e.target.checked);
                    }
                });
            }
        });
    }

    function startDataPolling() {
        setInterval(async () => {
            try {
                if (conditionId) {
                    await Promise.all([
                        fetchLifePrediction(),
                        fetchOilCondition(),
                        fetchAnomalyDetection(),
                        fetchWearHeatmap(),
                        fetchEfficiencyHistory()
                    ]);
                }
            } catch (error) {
                console.error('数据轮询失败:', error);
            }
        }, 2000);
    }

    async function startSimulation() {
        const params = {
            rotationSpeed: parseFloat(document.getElementById('rotation-speed').value),
            torque: parseFloat(document.getElementById('torque').value),
            oilViscosity: parseFloat(document.getElementById('oil-viscosity').value),
            rmsRoughness: parseFloat(document.getElementById('rms-roughness').value)
        };

        try {
            const response = await fetch(`${API_BASE}/api/start`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(params)
            });
            const result = await response.json();

            if (result.success) {
                isRunning = true;
                conditionId = result.conditionId;
                wearHistoryData = [];
                efficiencyChart.clear();
                updateStatusUI(true);
                startPolling();
                showNotification('模拟已启动');
            }
        } catch (error) {
            console.error('启动模拟失败:', error);
            showNotification('启动失败: ' + error.message, 'error');
        }
    }

    async function stopSimulation() {
        try {
            const response = await fetch(`${API_BASE}/api/stop`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });
            const result = await response.json();

            if (result.success) {
                isRunning = false;
                stopPolling();
                updateStatusUI(false);
                loadHistory();
                showNotification('模拟已停止，数据已保存');
            }
        } catch (error) {
            console.error('停止模拟失败:', error);
        }
    }

    async function resetSimulation() {
        try {
            const response = await fetch(`${API_BASE}/api/reset`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });
            const result = await response.json();

            if (result.success) {
                isRunning = false;
                conditionId = null;
                wearHistoryData = [];
                stopPolling();
                updateStatusUI(false);
                if (efficiencyChart) efficiencyChart.clear();
                loadHistory();
                showNotification('模拟已重置');
            }
        } catch (error) {
            console.error('重置模拟失败:', error);
        }
    }

    async function saveSnapshot() {
        if (!conditionId) {
            alert('请先启动模拟以创建工况记录');
            return;
        }

        try {
            const response = await fetch(`${API_BASE}/api/save-snapshot`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ condId: conditionId })
            });
            const result = await response.json();

            if (result.success) {
                showNotification('磨损快照已保存');
                loadHistory();
            }
        } catch (error) {
            console.error('保存快照失败:', error);
        }
    }

    function startBatchSimulation() {
        const params = {
            rotationSpeed: parseFloat(document.getElementById('rotation-speed').value),
            torque: parseFloat(document.getElementById('torque').value),
            oilViscosity: parseFloat(document.getElementById('oil-viscosity').value),
            rmsRoughness: parseFloat(document.getElementById('rms-roughness').value),
            totalSteps: 1000,
            batchSize: 50
        };

        const batchPanel = document.getElementById('batch-panel');
        batchPanel.classList.remove('hidden');

        if (batchEventSource) {
            batchEventSource.close();
        }

        fetch(`${API_BASE}/api/batch-simulation`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(params)
        }).then(response => {
            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            function readStream() {
                reader.read().then(({ done, value }) => {
                    if (done) {
                        batchPanel.classList.add('hidden');
                        showNotification('批量模拟完成');
                        loadHistory();
                        return;
                    }

                    const lines = decoder.decode(value).split('\n');
                    lines.forEach(line => {
                        if (line.startsWith('data: ')) {
                            try {
                                const data = JSON.parse(line.substring(6));
                                updateBatchProgress(data);
                            } catch (e) {
                            }
                        }
                    });

                    readStream();
                });
            }

            readStream();
        }).catch(error => {
            console.error('批量模拟失败:', error);
            batchPanel.classList.add('hidden');
        });
    }

    function updateBatchProgress(data) {
        if (data.progress !== undefined) {
            document.getElementById('batch-progress-text').textContent = `${data.progress}%`;
            document.getElementById('batch-progress-fill').style.width = `${data.progress}%`;
            document.getElementById('batch-steps').textContent = data.step || 0;
            document.getElementById('batch-time').textContent = (data.time || 0).toFixed(2);
            document.getElementById('batch-wear').textContent = (data.maxWear || 0).toFixed(4);
        }
    }

    function exportCSV() {
        if (!conditionId) {
            alert('请先启动模拟');
            return;
        }
        window.open(`${API_BASE}/api/export-csv/${conditionId}`, '_blank');
        showNotification('正在导出CSV...');
    }

    async function fetchLifePrediction() {
        try {
            const response = await fetch(`${API_BASE}/api/life-prediction`);
            const data = await response.json();
            updateLifePredictionUI(data);
        } catch (error) {
        }
    }

    async function fetchOilCondition() {
        try {
            const response = await fetch(`${API_BASE}/api/oil-condition`);
            const data = await response.json();
            updateOilConditionUI(data);
        } catch (error) {
        }
    }

    async function fetchAnomalyDetection() {
        try {
            const response = await fetch(`${API_BASE}/api/anomaly-detection`);
            const data = await response.json();
            updateAnomalyUI(data);
        } catch (error) {
        }
    }

    async function fetchWearHeatmap() {
        try {
            const response = await fetch(`${API_BASE}/api/wear-heatmap`);
            const data = await response.json();
            updateHeatmapUI(data);
        } catch (error) {
        }
    }

    async function fetchEfficiencyHistory() {
        try {
            const response = await fetch(`${API_BASE}/api/efficiency-history`);
            const data = await response.json();
            updateEfficiencyChart(data);
        } catch (error) {
        }
    }

    function updateLifePredictionUI(data) {
        if (data.status === 'insufficient_data') {
            document.getElementById('life-hours-value').textContent = '收集中...';
            document.getElementById('life-status-badge').textContent = `数据收集中 (${data.currentPoints || 0}/${data.requiredPoints || 20})`;
            document.getElementById('life-status-badge').className = 'status-indicator-life';
            document.getElementById('confidence-value').textContent = '-';
            document.getElementById('wear-progress').textContent = '0%';
            return;
        }

        document.getElementById('life-hours-value').textContent = data.remainingHours || '-';
        document.getElementById('confidence-value').textContent = (data.confidence * 100).toFixed(0) + '%';
        document.getElementById('wear-progress').textContent = data.wearPercentage + '%';

        const statusBadge = document.getElementById('life-status-badge');
        statusBadge.textContent = data.message;
        statusBadge.className = `status-indicator-life ${data.status}`;

        const recList = document.getElementById('recommendation-list');
        if (data.recommendations && data.recommendations.length > 0) {
            recList.innerHTML = data.recommendations.map(r => `<li>${r}</li>`).join('');
        }
    }

    function updateOilConditionUI(data) {
        const healthScore = parseFloat(data.healthScore) || 0;
        const healthFill = document.getElementById('oil-health-fill');
        healthFill.style.width = `${healthScore}%`;

        if (data.status === 'critical') {
            healthFill.className = 'oil-health-fill critical';
        } else if (data.status === 'warning') {
            healthFill.className = 'oil-health-fill warning';
        } else {
            healthFill.className = 'oil-health-fill';
        }

        document.getElementById('oil-health-score').textContent = data.healthScore + '%';
        document.getElementById('oil-operating-hours').textContent = (data.operatingHours || 0).toFixed(1) + 'h';
        document.getElementById('oil-degradation').textContent = data.viscosity?.degradation || '0%';
        document.getElementById('oil-status-text').textContent = data.message;

        const alertEl = document.getElementById('oil-change-alert');
        if (data.status === 'critical') {
            alertEl.className = 'oil-change-alert critical';
            document.getElementById('oil-alert-text').textContent = '立即换油！';
        } else if (data.status === 'warning') {
            alertEl.className = 'oil-change-alert';
            document.getElementById('oil-alert-text').textContent = '建议近期换油';
        } else {
            alertEl.className = 'oil-change-alert';
            document.getElementById('oil-alert-text').textContent = '按计划换油';
        }
    }

    function updateAnomalyUI(data) {
        const alertBadge = document.getElementById('alert-badge');
        const anomalyStatus = document.getElementById('anomaly-status');
        const anomalyList = document.getElementById('anomaly-list');

        if (data.hasAnomalies && data.anomalies.length > 0) {
            alertBadge.classList.remove('hidden');
            alertBadge.textContent = `⚠️ ${data.anomalies.length}`;
            alertBadge.className = data.alert?.level === 'critical' ? 'alert-badge critical' : 'alert-badge';

            anomalyStatus.textContent = data.alert?.summary || `${data.anomalies.length}个异常`;
            anomalyStatus.className = `anomaly-status ${data.alert?.level || 'warning'}`;

            anomalyList.innerHTML = data.anomalies.map(a => `
                <div class="anomaly-item ${a.severity}">
                    <div class="anomaly-type">${a.message}</div>
                    <div class="anomaly-message">值: ${a.value?.toFixed(4) || a.type}</div>
                </div>
            `).join('');
        } else {
            alertBadge.classList.add('hidden');
            anomalyStatus.textContent = '正常';
            anomalyStatus.className = 'anomaly-status';
            anomalyList.innerHTML = '<div class="no-anomalies">系统运行正常，未检测到异常</div>';
        }
    }

    function updateHeatmapUI(data) {
        if (data.heatmapData && wearHeatmap) {
            wearHeatmap.updateData(data.heatmapData, data.stats);
            
            document.getElementById('heatmap-max').textContent = (data.stats?.maxWear || 0).toFixed(4) + ' μm';
            document.getElementById('heatmap-min').textContent = (data.stats?.minWear || 0).toFixed(4) + ' μm';
            document.getElementById('heatmap-avg').textContent = (data.stats?.avgWear || 0).toFixed(4) + ' μm';
            document.getElementById('heatmap-cv').textContent = (data.stats?.stdDev / (data.stats?.avgWear || 1)).toFixed(3);
            document.getElementById('heatmap-max-label').textContent = (data.stats?.maxWear || 0).toFixed(2) + ' μm';
        }
    }

    function updateEfficiencyChart(data) {
        if (data.timestamps && data.timestamps.length > 1 && efficiencyChart) {
            for (let i = 0; i < data.timestamps.length; i++) {
                efficiencyChart.addData(
                    data.timestamps[i],
                    data.efficiency[i],
                    data.wearRate[i] * 1000,
                    data.lambda[i]
                );
            }
        }
    }

    function startPolling() {
        if (pollingInterval) return;

        pollingInterval = setInterval(async () => {
            try {
                const response = await fetch(`${API_BASE}/api/status`);
                const data = await response.json();
                updateDisplay(data.state, data.wearDistribution, data.wearHistory);
            } catch (error) {
                console.error('获取状态失败:', error);
            }
        }, 50);
    }

    function stopPolling() {
        if (pollingInterval) {
            clearInterval(pollingInterval);
            pollingInterval = null;
        }
    }

    function updateDisplay(state, wearDistribution, wearHistory) {
        if (!state) return;

        document.getElementById('sim-time').textContent = `模拟时间: ${state.time.toFixed(2)}s`;
        document.getElementById('condition-id').textContent = `工况ID: ${conditionId || '-'}`;

        if (state.dominantRegime) {
            const regimeDisplay = document.getElementById('regime-display');
            regimeDisplay.textContent = `润滑状态: ${REGIME_NAMES[state.dominantRegime] || state.dominantRegime}`;
            regimeDisplay.style.background = REGIME_COLORS[state.dominantRegime] || '#607d8b';
            regimeDisplay.style.opacity = '0.2';
        }

        if (state.avgLambda !== undefined) {
            document.getElementById('lambda-display').textContent = `λ: ${state.avgLambda.toFixed(2)}`;
        }

        const efficiency = (state.efficiency || 0.98) * 100;
        document.getElementById('efficiency-value').textContent = `${efficiency.toFixed(2)}%`;
        const effBar = document.getElementById('efficiency-bar');
        effBar.style.width = `${efficiency}%`;
        effBar.style.background = efficiency > 95 ? 'linear-gradient(90deg, #4caf50, #8bc34a)' :
                                  efficiency > 90 ? 'linear-gradient(90deg, #ffeb3b, #ffc107)' :
                                  'linear-gradient(90deg, #ff9800, #f44336)';

        const maxWear = state.totalWearDepth || 0;
        document.getElementById('max-wear-value').textContent = `${maxWear.toFixed(4)} μm`;
        const wearBar = document.getElementById('wear-bar');
        const wearPercent = Math.min(maxWear / 100 * 100, 100);
        wearBar.style.width = `${wearPercent}%`;
        wearBar.style.background = 'linear-gradient(90deg, #fce4ec, #f48fb1, #c2185b)';

        if (wearDistribution && wearDistribution.length > 0) {
            const avgPressure = wearDistribution.reduce((sum, d) => sum + d.filmPressure, 0) / wearDistribution.length;
            const avgFilm = wearDistribution.reduce((sum, d) => sum + d.filmThickness, 0) / wearDistribution.length;

            document.getElementById('avg-pressure-value').textContent = `${avgPressure.toFixed(2)} MPa`;
            document.getElementById('avg-film-value').textContent = `${avgFilm.toFixed(3)} μm`;

            const pressBar = document.getElementById('pressure-bar');
            const pressPercent = Math.min(avgPressure / 200 * 100, 100);
            pressBar.style.width = `${pressPercent}%`;

            const filmBar = document.getElementById('film-bar');
            const filmPercent = Math.min(avgFilm / 10 * 100, 100);
            filmBar.style.width = `${filmPercent}%`;

            const regimes = wearDistribution.map(d => d.lubricationRegime);
            const regimeCounts = {
                'full_film': regimes.filter(r => r === 'full_film').length,
                'mixed': regimes.filter(r => r === 'mixed').length,
                'boundary': regimes.filter(r => r === 'boundary').length,
                'dry': regimes.filter(r => r === 'dry').length
            };
            updateRegimeDistribution(regimeCounts);

            GearRenderer.updateState({
                angularPosition: state.angularPosition,
                wearDepths: wearDistribution.map(d => d.wearDepth),
                filmPressures: wearDistribution.map(d => d.filmPressure),
                filmThicknesses: wearDistribution.map(d => d.filmThickness),
                lubricationRegimes: wearDistribution.map(d => d.lubricationRegime)
            });

            if (distributionChart) {
                distributionChart.updateData(wearDistribution);
            }
        }

        if (state.wearProfile) {
            updateWearProfile(state.wearProfile);
        }

        if (wearHistory && wearHistory.length > 0) {
            wearHistoryData = wearHistory;
            updateWearHistoryChart(wearHistory);
        }
    }

    function updateRegimeDistribution(regimeCounts) {
        const total = Object.values(regimeCounts).reduce((a, b) => a + b, 0) || 1;

        ['full_film', 'mixed', 'boundary', 'dry'].forEach(regime => {
            const count = regimeCounts[regime] || 0;
            const percent = (count / total) * 100;
            const bar = document.getElementById(`bar-${regime}`);
            const countSpan = document.getElementById(`count-${regime}`);
            if (bar) bar.style.width = `${percent}%`;
            if (countSpan) countSpan.textContent = count;
        });
    }

    function updateWearProfile(profile) {
        if (profile.wearRate !== undefined) {
            document.getElementById('wear-rate-value').textContent = `${profile.wearRate.toFixed(6)} μm/s`;
        }
        if (profile.avgDepth !== undefined) {
            document.getElementById('avg-wear-value').textContent = `${profile.avgDepth.toFixed(4)} μm`;
        }
        if (profile.stdDev !== undefined) {
            document.getElementById('std-dev-value').textContent = profile.stdDev.toFixed(4);
        }
        if (profile.skewness !== undefined) {
            document.getElementById('skewness-value').textContent = profile.skewness.toFixed(3);
        }
        if (profile.kurtosis !== undefined) {
            document.getElementById('kurtosis-value').textContent = profile.kurtosis.toFixed(3);
        }
        if (profile.accumulatedCycles !== undefined) {
            document.getElementById('cycles-value').textContent = Math.round(profile.accumulatedCycles).toLocaleString();
        }
    }

    function updateWearHistoryChart(history) {
        const canvas = document.getElementById('history-canvas');
        if (!canvas) return;

        const ctx = canvas.getContext('2d');
        const width = canvas.width;
        const height = canvas.height;

        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = '#0d1117';
        ctx.fillRect(0, 0, width, height);

        if (history.length < 2) return;

        const padding = { top: 20, right: 20, bottom: 30, left: 60 };
        const chartWidth = width - padding.left - padding.right;
        const chartHeight = height - padding.top - padding.bottom;

        const maxTime = Math.max(...history.map(h => h.time), 1);
        const maxWear = Math.max(...history.map(h => h.totalWear), 0.001);

        ctx.strokeStyle = 'rgba(226, 232, 240, 0.1)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= 5; i++) {
            const y = padding.top + (chartHeight / 5) * i;
            ctx.beginPath();
            ctx.moveTo(padding.left, y);
            ctx.lineTo(width - padding.right, y);
            ctx.stroke();

            const value = maxWear * (1 - i / 5);
            ctx.fillStyle = 'rgba(226, 232, 240, 0.6)';
            ctx.font = '10px sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText(value.toFixed(2) + ' μm', padding.left - 5, y + 3);
        }

        ctx.strokeStyle = 'rgba(226, 232, 240, 0.3)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(padding.left, height - padding.bottom);
        ctx.lineTo(width - padding.right, height - padding.bottom);
        ctx.stroke();

        ctx.fillStyle = 'rgba(226, 232, 240, 0.6)';
        ctx.textAlign = 'center';
        for (let i = 0; i <= 5; i++) {
            const x = padding.left + (chartWidth / 5) * i;
            const value = maxTime * (i / 5);
            ctx.fillText(value.toFixed(0) + 's', x, height - padding.bottom + 15);
        }

        ctx.beginPath();
        history.forEach((point, i) => {
            const x = padding.left + (point.time / maxTime) * chartWidth;
            const y = padding.top + (1 - point.totalWear / maxWear) * chartHeight;
            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        });
        ctx.strokeStyle = '#c2185b';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        const lastPoint = history[history.length - 1];
        const lastX = padding.left + (lastPoint.time / maxTime) * chartWidth;
        const lastY = padding.top + (1 - lastPoint.totalWear / maxWear) * chartHeight;
        ctx.lineTo(lastX, height - padding.bottom);
        ctx.lineTo(padding.left + (history[0].time / maxTime) * chartWidth, height - padding.bottom);
        ctx.closePath();
        const gradient = ctx.createLinearGradient(0, padding.top, 0, height - padding.bottom);
        gradient.addColorStop(0, 'rgba(194, 24, 91, 0.3)');
        gradient.addColorStop(1, 'rgba(194, 24, 91, 0)');
        ctx.fillStyle = gradient;
        ctx.fill();

        ctx.fillStyle = 'rgba(226, 232, 240, 0.8)';
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('累积磨损深度 (μm)', 5, 12);
    }

    function updateStatusUI(running) {
        const indicator = document.getElementById('status-indicator');
        if (running) {
            indicator.className = 'status-indicator running';
            indicator.textContent = '● 运行中';
        } else {
            indicator.className = 'status-indicator stopped';
            indicator.textContent = '● 已停止';
        }
    }

    async function loadHistory() {
        try {
            const response = await fetch(`${API_BASE}/api/conditions`);
            const conditions = await response.json();

            const historyList = document.getElementById('history-list');
            if (historyList) {
                if (conditions.length === 0) {
                    historyList.innerHTML = '<div class="empty-history">暂无记录</div>';
                    return;
                }

                historyList.innerHTML = conditions.map(c => `
                    <div class="history-item" data-id="${c.id}">
                        <div class="history-header">
                            <span class="history-id">工况 #${c.id}</span>
                            <span class="history-time">${new Date(c.timestamp).toLocaleString('zh-CN')}</span>
                        </div>
                        <div class="history-details">
                            <span>转速: ${c.rotation_speed} rpm</span>
                            <span>扭矩: ${c.torque} N·m</span>
                            <span>粘度: ${c.oil_viscosity} Pa·s</span>
                            ${c.duration ? `<span>时长: ${c.duration.toFixed(1)}s</span>` : ''}
                        </div>
                    </div>
                `).join('');

                historyList.querySelectorAll('.history-item').forEach(item => {
                    item.addEventListener('click', () => loadConditionSnapshots(item.dataset.id));
                });
            }
        } catch (error) {
            console.error('加载历史失败:', error);
        }
    }

    async function loadConditionSnapshots(id) {
        try {
            const [snapshots, profileSnapshots, predictions] = await Promise.all([
                fetch(`${API_BASE}/api/snapshots/${id}`).then(r => r.json()),
                fetch(`${API_BASE}/api/profile-snapshots/${id}`).then(r => r.json()),
                fetch(`${API_BASE}/api/life-predictions/${id}`).then(r => r.json())
            ]);

            console.log('工况详情:', { id, snapshots, profileSnapshots, predictions });
            showNotification(`已加载工况 #${id} 的 ${snapshots.length || 0} 条快照`);
        } catch (error) {
            console.error('加载快照失败:', error);
        }
    }

    function showNotification(message, type = 'success') {
        const notification = document.createElement('div');
        notification.className = 'notification';
        if (type === 'error') {
            notification.style.background = 'linear-gradient(135deg, #f44336, #c2185b)';
        }
        notification.textContent = message;
        document.body.appendChild(notification);

        setTimeout(() => {
            notification.classList.add('show');
        }, 10);

        setTimeout(() => {
            notification.classList.remove('show');
            setTimeout(() => notification.remove(), 300);
        }, 2500);
    }

    function cleanup() {
        stopPolling();
        if (batchEventSource) batchEventSource.close();
        GearRenderer.cleanup();
    }

    return {
        init,
        cleanup
    };
})();

window.addEventListener('DOMContentLoaded', App.init);
window.addEventListener('beforeunload', App.cleanup);
