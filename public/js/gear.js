const GearRenderer = (function() {
    let canvas, ctx;
    let oilCanvas, oilCtx;
    let distributionCanvas, distCtx;

    let animationId = null;
    let lastTime = 0;
    let simState = {
        angularPosition: 0,
        wearDepths: new Array(24).fill(0),
        filmPressures: new Array(24).fill(0),
        filmThicknesses: new Array(24).fill(0),
        lubricationRegimes: new Array(24).fill('mixed')
    };
    let viewOptions = {
        showPressure: true,
        showWear: true,
        showOil: true,
        showRegime: true
    };

    let oilParticles = [];

    function init() {
        canvas = document.getElementById('gear-canvas');
        ctx = canvas.getContext('2d');
        oilCanvas = document.getElementById('oil-canvas');
        oilCtx = oilCanvas.getContext('2d');
        distributionCanvas = document.getElementById('distribution-canvas');
        distCtx = distributionCanvas.getContext('2d');

        initOilParticles();
        setupEventListeners();
        requestAnimationFrame(render);
    }

    function initOilParticles() {
        oilParticles = [];
        for (let i = 0; i < 80; i++) {
            oilParticles.push({
                x: Math.random() * 700,
                y: Math.random() * 200,
                vx: (Math.random() - 0.5) * 2,
                vy: (Math.random() - 0.5) * 1,
                radius: 3 + Math.random() * 5,
                alpha: 0.3 + Math.random() * 0.5
            });
        }
    }

    function setupEventListeners() {
        document.getElementById('show-pressure').addEventListener('change', (e) => {
            viewOptions.showPressure = e.target.checked;
        });
        document.getElementById('show-wear').addEventListener('change', (e) => {
            viewOptions.showWear = e.target.checked;
        });
        document.getElementById('show-oil').addEventListener('change', (e) => {
            viewOptions.showOil = e.target.checked;
        });
        const showRegimeCheckbox = document.getElementById('show-regime');
        if (showRegimeCheckbox) {
            showRegimeCheckbox.addEventListener('change', (e) => {
                viewOptions.showRegime = e.target.checked;
            });
        }
    }

    function updateState(newState) {
        if (newState.angularPosition !== undefined) {
            simState.angularPosition = newState.angularPosition;
        }
        if (newState.wearDepths) {
            simState.wearDepths = [...newState.wearDepths];
        }
        if (newState.filmPressures) {
            simState.filmPressures = [...newState.filmPressures];
        }
        if (newState.filmThicknesses) {
            simState.filmThicknesses = [...newState.filmThicknesses];
        }
        if (newState.lubricationRegimes) {
            simState.lubricationRegimes = [...newState.lubricationRegimes];
        }
    }

    function render(timestamp) {
        const dt = (timestamp - lastTime) / 1000;
        lastTime = timestamp;

        drawGearMesh();
        drawOilFlow(dt);
        drawDistribution();

        animationId = requestAnimationFrame(render);
    }

    function drawGearMesh() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const centerX = 350;
        const centerY = 250;
        const gearRadius = 100;
        const numTeeth = 24;
        const module = 4;
        const toothHeight = module * 2.25;

        drawGear(centerX - gearRadius - 30, centerY, gearRadius, numTeeth, module,
            simState.angularPosition, false);
        drawGear(centerX + gearRadius + 30, centerY, gearRadius, numTeeth, module,
            -simState.angularPosition, true);
    }

    function drawGear(cx, cy, radius, numTeeth, mod, angle, isDriven) {
        const toothHeight = mod * 2.25;
        const pitchRadius = radius;
        const outerRadius = pitchRadius + mod;
        const rootRadius = pitchRadius - mod * 1.25;

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);

        const baseGradient = ctx.createRadialGradient(0, 0, rootRadius * 0.5, 0, 0, outerRadius);
        baseGradient.addColorStop(0, '#4a5568');
        baseGradient.addColorStop(0.7, '#2d3748');
        baseGradient.addColorStop(1, '#1a202c');

        ctx.beginPath();
        for (let i = 0; i <= numTeeth; i++) {
            const toothAngle = (i / numTeeth) * 2 * Math.PI;
            const nextToothAngle = ((i + 1) / numTeeth) * 2 * Math.PI;
            const halfTooth = (nextToothAngle - toothAngle) / 4;

            const wearFactor = getWearFactor(i % numTeeth);
            const pressureFactor = getPressureFactor(i % numTeeth);

            const rootR = rootRadius + wearFactor * 8;
            const outerR = outerRadius - wearFactor * 5;

            const x1 = Math.cos(toothAngle - halfTooth * 1.5) * rootR;
            const y1 = Math.sin(toothAngle - halfTooth * 1.5) * rootR;

            if (i === 0) {
                ctx.moveTo(x1, y1);
            }

            const cp1x = Math.cos(toothAngle - halfTooth) * (rootR + (outerR - rootR) * 0.3);
            const cp1y = Math.sin(toothAngle - halfTooth) * (rootR + (outerR - rootR) * 0.3);

            const x2 = Math.cos(toothAngle - halfTooth * 0.5) * outerR;
            const y2 = Math.sin(toothAngle - halfTooth * 0.5) * outerR;

            ctx.quadraticCurveTo(cp1x, cp1y, x2, y2);

            const cp2x = Math.cos(toothAngle) * (outerR * 1.05);
            const cp2y = Math.sin(toothAngle) * (outerR * 1.05);

            const x3 = Math.cos(toothAngle + halfTooth * 0.5) * outerR;
            const y3 = Math.sin(toothAngle + halfTooth * 0.5) * outerR;

            ctx.quadraticCurveTo(cp2x, cp2y, x3, y3);

            const cp3x = Math.cos(toothAngle + halfTooth) * (rootR + (outerR - rootR) * 0.3);
            const cp3y = Math.sin(toothAngle + halfTooth) * (rootR + (outerR - rootR) * 0.3);

            const x4 = Math.cos(toothAngle + halfTooth * 1.5) * rootR;
            const y4 = Math.sin(toothAngle + halfTooth * 1.5) * rootR;

            ctx.quadraticCurveTo(cp3x, cp3y, x4, y4);
        }
        ctx.closePath();

        ctx.fillStyle = baseGradient;
        ctx.fill();
        ctx.strokeStyle = '#1a202c';
        ctx.lineWidth = 2;
        ctx.stroke();

        if (viewOptions.showPressure) {
            for (let i = 0; i < numTeeth; i++) {
                const toothAngle = (i / numTeeth) * 2 * Math.PI;
                const pressure = simState.filmPressures[i] || 0;
                const normalizedPressure = Math.min(pressure / 100, 1);

                if (normalizedPressure > 0.01) {
                    const baseR = pitchRadius + mod * 0.5;
                    const pressureHeight = normalizedPressure * 30;
                    const startAngle = toothAngle - 0.05;
                    const endAngle = toothAngle + 0.05;

                    const pressureGradient = ctx.createRadialGradient(
                        Math.cos(toothAngle) * baseR,
                        Math.sin(toothAngle) * baseR,
                        0,
                        Math.cos(toothAngle) * baseR,
                        Math.sin(toothAngle) * baseR,
                        pressureHeight
                    );

                    const color = getPressureColor(normalizedPressure);
                    pressureGradient.addColorStop(0, color.replace('1)', '0.8)'));
                    pressureGradient.addColorStop(1, color.replace('1)', '0)'));

                    ctx.beginPath();
                    ctx.moveTo(
                        Math.cos(toothAngle) * baseR,
                        Math.sin(toothAngle) * baseR
                    );
                    ctx.arc(
                        Math.cos(toothAngle) * baseR,
                        Math.sin(toothAngle) * baseR,
                        pressureHeight,
                        startAngle,
                        endAngle
                    );
                    ctx.closePath();
                    ctx.fillStyle = pressureGradient;
                    ctx.fill();
                }
            }
        }

        if (viewOptions.showWear) {
            for (let i = 0; i < numTeeth; i++) {
                const toothAngle = (i / numTeeth) * 2 * Math.PI;
                const wear = simState.wearDepths[i] || 0;
                const normalizedWear = Math.min(wear / 5, 1);

                if (normalizedWear > 0.01) {
                    const baseR = pitchRadius + mod * 0.3;
                    const wearSize = normalizedWear * 12;

                    ctx.beginPath();
                    ctx.arc(
                        Math.cos(toothAngle) * baseR,
                        Math.sin(toothAngle) * baseR,
                        wearSize,
                        0,
                        Math.PI * 2
                    );

                    const wearColor = getWearColor(normalizedWear);
                    const wearGradient = ctx.createRadialGradient(
                        Math.cos(toothAngle) * baseR,
                        Math.sin(toothAngle) * baseR,
                        0,
                        Math.cos(toothAngle) * baseR,
                        Math.sin(toothAngle) * baseR,
                        wearSize
                    );
                    wearGradient.addColorStop(0, wearColor.replace('1)', '0.6)'));
                    wearGradient.addColorStop(1, wearColor.replace('1)', '0)'));

                    ctx.fillStyle = wearGradient;
                    ctx.fill();
                }
            }
        }

        if (viewOptions.showRegime) {
            for (let i = 0; i < numTeeth; i++) {
                const toothAngle = (i / numTeeth) * 2 * Math.PI;
                const regime = simState.lubricationRegimes[i] || 'mixed';
                const baseR = outerRadius + 8;

                let color = '#ffeb3b';
                if (regime === 'full_film') color = '#4caf50';
                else if (regime === 'boundary') color = '#ff9800';
                else if (regime === 'dry') color = '#f44336';

                const indicatorAngle = toothAngle - 0.04;
                const indicatorAngleEnd = toothAngle + 0.04;

                ctx.beginPath();
                ctx.moveTo(
                    Math.cos(toothAngle) * (baseR - 2),
                    Math.sin(toothAngle) * (baseR - 2)
                );
                ctx.arc(
                    Math.cos(toothAngle) * baseR,
                    Math.sin(toothAngle) * baseR,
                    6,
                    indicatorAngle,
                    indicatorAngleEnd
                );
                ctx.closePath();
                ctx.fillStyle = color;
                ctx.globalAlpha = 0.8;
                ctx.fill();
                ctx.globalAlpha = 1;
            }
        }

        ctx.beginPath();
        ctx.arc(0, 0, pitchRadius * 0.3, 0, Math.PI * 2);
        ctx.fillStyle = '#1a202c';
        ctx.fill();
        ctx.strokeStyle = '#4a5568';
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fillStyle = isDriven ? '#48bb78' : '#f56565';
        ctx.fill();

        ctx.restore();

        const label = isDriven ? '从动轮' : '主动轮';
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, cx, cy + pitchRadius + 30);
    }

    function getWearFactor(toothIndex) {
        const wear = simState.wearDepths[toothIndex] || 0;
        return Math.min(wear / 10, 1);
    }

    function getPressureFactor(toothIndex) {
        const pressure = simState.filmPressures[toothIndex] || 0;
        return Math.min(pressure / 100, 1);
    }

    function getPressureColor(pressure) {
        const colors = [
            'rgba(26, 35, 126, 1)',
            'rgba(33, 150, 243, 1)',
            'rgba(76, 175, 80, 1)',
            'rgba(255, 235, 59, 1)',
            'rgba(244, 67, 54, 1)'
        ];
        const index = Math.min(Math.floor(pressure * (colors.length - 1)), colors.length - 1);
        return colors[index];
    }

    function getWearColor(wear) {
        const colors = [
            'rgba(252, 228, 236, 1)',
            'rgba(244, 143, 177, 1)',
            'rgba(194, 24, 91, 1)'
        ];
        const index = Math.min(Math.floor(wear * (colors.length - 1)), colors.length - 1);
        return colors[index];
    }

    function drawOilFlow(dt) {
        oilCtx.clearRect(0, 0, oilCanvas.width, oilCanvas.height);

        oilCtx.fillStyle = '#0d1117';
        oilCtx.fillRect(0, 0, oilCanvas.width, oilCanvas.height);

        if (!viewOptions.showOil) return;

        oilParticles.forEach((p, i) => {
            p.x += p.vx * dt * 60;
            p.y += p.vy * dt * 60;

            p.vy += 0.01;
            p.vx += (Math.random() - 0.5) * 0.05;

            if (p.x < -10) p.x = oilCanvas.width + 10;
            if (p.x > oilCanvas.width + 10) p.x = -10;
            if (p.y < -10) p.y = oilCanvas.height + 10;
            if (p.y > oilCanvas.height + 10) p.y = -10;

            const thickness = simState.filmThicknesses[i % 24] || 1;
            const normalizedThickness = Math.min(thickness / 5, 1);
            p.alpha = 0.2 + normalizedThickness * 0.5;

            const gradient = oilCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius);
            gradient.addColorStop(0, `rgba(33, 150, 243, ${p.alpha})`);
            gradient.addColorStop(0.5, `rgba(33, 150, 243, ${p.alpha * 0.5})`);
            gradient.addColorStop(1, 'rgba(33, 150, 243, 0)');

            oilCtx.beginPath();
            oilCtx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
            oilCtx.fillStyle = gradient;
            oilCtx.fill();
        });

        oilCtx.fillStyle = 'rgba(33, 150, 243, 0.1)';
        for (let x = 0; x < oilCanvas.width; x += 50) {
            for (let y = 0; y < oilCanvas.height; y += 50) {
                const phase = (x + y) * 0.01 + simState.angularPosition * 3;
                const wave = Math.sin(phase) * 0.3 + 0.7;
                oilCtx.fillStyle = `rgba(33, 150, 243, ${0.05 * wave})`;
                oilCtx.fillRect(x, y, 50, 50);
            }
        }

        oilCtx.fillStyle = 'rgba(226, 232, 240, 0.7)';
        oilCtx.font = '12px sans-serif';
        oilCtx.textAlign = 'left';
        oilCtx.fillText('润滑油流动模拟', 10, 20);
    }

    function drawDistribution() {
        distCtx.clearRect(0, 0, distributionCanvas.width, distributionCanvas.height);

        distCtx.fillStyle = '#0d1117';
        distCtx.fillRect(0, 0, distributionCanvas.width, distributionCanvas.height);

        const numTeeth = 24;
        const barWidth = distributionCanvas.width / (numTeeth * 2);
        const maxHeight = distributionCanvas.height - 60;

        distCtx.fillStyle = 'rgba(226, 232, 240, 0.7)';
        distCtx.font = '12px sans-serif';
        distCtx.textAlign = 'left';
        distCtx.fillText('油膜压力分布 (MPa)', 10, 15);
        distCtx.fillText('磨损深度分布 (μm)', distributionCanvas.width / 2 + 10, 15);

        let maxPressure = 0;
        let maxWear = 0;
        for (let i = 0; i < numTeeth; i++) {
            maxPressure = Math.max(maxPressure, simState.filmPressures[i] || 0);
            maxWear = Math.max(maxWear, simState.wearDepths[i] || 0);
        }
        maxPressure = Math.max(maxPressure, 1);
        maxWear = Math.max(maxWear, 0.1);

        for (let i = 0; i < numTeeth; i++) {
            const x = 10 + i * barWidth * 2;

            const pressure = simState.filmPressures[i] || 0;
            const pressureHeight = (pressure / maxPressure) * maxHeight;
            const pressureColor = getPressureColor(pressure / maxPressure);

            const grad1 = distCtx.createLinearGradient(x, distributionCanvas.height - 40, x, distributionCanvas.height - 40 - pressureHeight);
            grad1.addColorStop(0, pressureColor.replace('1)', '0.3)'));
            grad1.addColorStop(1, pressureColor);

            distCtx.fillStyle = grad1;
            distCtx.fillRect(x, distributionCanvas.height - 40 - pressureHeight, barWidth, pressureHeight);

            distCtx.strokeStyle = 'rgba(226, 232, 240, 0.3)';
            distCtx.lineWidth = 0.5;
            distCtx.strokeRect(x, distributionCanvas.height - 40 - pressureHeight, barWidth, pressureHeight);

            const wear = simState.wearDepths[i] || 0;
            const wearHeight = (wear / maxWear) * maxHeight;
            const wearColor = getWearColor(wear / maxWear);
            const wearX = distributionCanvas.width / 2 + 10 + i * barWidth * 2;

            const grad2 = distCtx.createLinearGradient(wearX, distributionCanvas.height - 40, wearX, distributionCanvas.height - 40 - wearHeight);
            grad2.addColorStop(0, wearColor.replace('1)', '0.3)'));
            grad2.addColorStop(1, wearColor);

            distCtx.fillStyle = grad2;
            distCtx.fillRect(wearX, distributionCanvas.height - 40 - wearHeight, barWidth, wearHeight);

            distCtx.strokeStyle = 'rgba(226, 232, 240, 0.3)';
            distCtx.strokeRect(wearX, distributionCanvas.height - 40 - wearHeight, barWidth, wearHeight);
        }

        distCtx.fillStyle = 'rgba(226, 232, 240, 0.5)';
        distCtx.font = '10px sans-serif';
        distCtx.textAlign = 'center';
        for (let i = 0; i < numTeeth; i += 4) {
            distCtx.fillText(`T${i + 1}`, 10 + i * barWidth * 2 + barWidth, distributionCanvas.height - 25);
            distCtx.fillText(`T${i + 1}`, distributionCanvas.width / 2 + 10 + i * barWidth * 2 + barWidth, distributionCanvas.height - 25);
        }

        distCtx.strokeStyle = 'rgba(226, 232, 240, 0.3)';
        distCtx.beginPath();
        distCtx.moveTo(10, distributionCanvas.height - 40);
        distCtx.lineTo(distributionCanvas.width / 2 - 10, distributionCanvas.height - 40);
        distCtx.moveTo(distributionCanvas.width / 2 + 10, distributionCanvas.height - 40);
        distCtx.lineTo(distributionCanvas.width - 10, distributionCanvas.height - 40);
        distCtx.stroke();
    }

    function cleanup() {
        if (animationId) {
            cancelAnimationFrame(animationId);
        }
    }

    return {
        init,
        updateState,
        cleanup
    };
})();
