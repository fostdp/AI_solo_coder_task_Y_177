class EfficiencyChart {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        this.width = this.canvas.width;
        this.height = this.canvas.height;
        this.maxPoints = 200;
        this.data = {
            timestamps: [],
            efficiency: [],
            wearRate: [],
            lambda: []
        };
        this.colors = {
            efficiency: '#4caf50',
            wearRate: '#f44336',
            lambda: '#2196f3'
        };
    }

    addData(timestamp, efficiency, wearRate, lambda) {
        this.data.timestamps.push(timestamp);
        this.data.efficiency.push(efficiency);
        this.data.wearRate.push(wearRate);
        this.data.lambda.push(lambda);

        if (this.data.timestamps.length > this.maxPoints) {
            this.data.timestamps.shift();
            this.data.efficiency.shift();
            this.data.wearRate.shift();
            this.data.lambda.shift();
        }

        this.draw();
    }

    draw() {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        if (this.data.timestamps.length < 2) return;

        const padding = { left: 60, right: 20, top: 20, bottom: 40 };
        const chartWidth = this.width - padding.left - padding.right;
        const chartHeight = this.height - padding.top - padding.bottom;

        this.drawGrid(ctx, padding, chartWidth, chartHeight);

        this.drawLine(ctx, this.data.efficiency, this.colors.efficiency, 
            padding, chartWidth, chartHeight, 0.95, 1.0, 1);

        this.drawLine(ctx, this.data.lambda, this.colors.lambda,
            padding, chartWidth, chartHeight, 0, 6, 2);

        this.drawLine(ctx, this.data.wearRate, this.colors.wearRate,
            padding, chartWidth, chartHeight, 0, this.getMax(this.data.wearRate) * 1.2 || 1, 3);

        this.drawAxes(ctx, padding, chartWidth, chartHeight);
    }

    drawGrid(ctx, padding, chartWidth, chartHeight) {
        ctx.strokeStyle = '#e0e0e0';
        ctx.lineWidth = 0.5;

        for (let i = 0; i <= 5; i++) {
            const y = padding.top + (chartHeight / 5) * i;
            ctx.beginPath();
            ctx.moveTo(padding.left, y);
            ctx.lineTo(padding.left + chartWidth, y);
            ctx.stroke();
        }

        for (let i = 0; i <= 10; i++) {
            const x = padding.left + (chartWidth / 10) * i;
            ctx.beginPath();
            ctx.moveTo(x, padding.top);
            ctx.lineTo(x, padding.top + chartHeight);
            ctx.stroke();
        }
    }

    drawLine(ctx, data, color, padding, chartWidth, chartHeight, minVal, maxVal, yAxisIndex) {
        if (data.length < 2) return;

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();

        for (let i = 0; i < data.length; i++) {
            const x = padding.left + (chartWidth / (this.data.timestamps.length - 1)) * i;
            const normalizedValue = (data[i] - minVal) / (maxVal - minVal);
            const y = padding.top + chartHeight - (normalizedValue * chartHeight);

            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, y);
            }
        }

        ctx.stroke();
    }

    drawAxes(ctx, padding, chartWidth, chartHeight) {
        ctx.strokeStyle = '#333';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padding.left, padding.top);
        ctx.lineTo(padding.left, padding.top + chartHeight);
        ctx.lineTo(padding.left + chartWidth, padding.top + chartHeight);
        ctx.stroke();

        ctx.fillStyle = '#333';
        ctx.font = '10px Arial';
        ctx.textAlign = 'right';

        ctx.fillStyle = this.colors.efficiency;
        ctx.fillText('100%', padding.left - 5, padding.top + 10);
        ctx.fillText('95%', padding.left - 5, padding.top + chartHeight - 5);

        ctx.fillStyle = this.colors.lambda;
        ctx.textAlign = 'left';
        ctx.fillText('λ=6', padding.left + chartWidth + 5, padding.top + 10);
        ctx.fillText('λ=0', padding.left + chartWidth + 5, padding.top + chartHeight - 5);

        ctx.fillStyle = '#333';
        ctx.textAlign = 'center';
        ctx.fillText('时间 (s)', padding.left + chartWidth / 2, this.height - 10);
    }

    getMax(arr) {
        if (arr.length === 0) return 1;
        return Math.max(...arr, 1e-9);
    }

    clear() {
        this.data = {
            timestamps: [],
            efficiency: [],
            wearRate: [],
            lambda: []
        };
        this.draw();
    }
}

class DistributionChart {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        this.width = this.canvas.width;
        this.height = this.canvas.height;
        this.data = [];
    }

    updateData(distribution) {
        this.data = distribution;
        this.draw();
    }

    draw() {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        if (this.data.length === 0) return;

        const padding = { left: 60, right: 20, top: 20, bottom: 40 };
        const chartWidth = this.width - padding.left - padding.right;
        const chartHeight = this.height - padding.top - padding.bottom;
        const barWidth = chartWidth / this.data.length - 2;

        const maxPressure = Math.max(...this.data.map(d => d.filmPressure), 1);
        const maxWear = Math.max(...this.data.map(d => d.wearDepth), 1e-9);

        for (let i = 0; i < this.data.length; i++) {
            const x = padding.left + i * (chartWidth / this.data.length);
            
            const pressureHeight = (this.data[i].filmPressure / maxPressure) * (chartHeight / 2);
            const wearHeight = (this.data[i].wearDepth / maxWear) * (chartHeight / 2);

            const pressureGradient = ctx.createLinearGradient(0, padding.top, 0, padding.top + chartHeight / 2);
            pressureGradient.addColorStop(0, '#4caf50');
            pressureGradient.addColorStop(1, '#1a237e');
            ctx.fillStyle = pressureGradient;
            ctx.fillRect(x, padding.top + chartHeight / 2 - pressureHeight, barWidth, pressureHeight);

            const wearGradient = ctx.createLinearGradient(0, padding.top + chartHeight / 2, 0, this.height - padding.bottom);
            wearGradient.addColorStop(0, '#ffcdd2');
            wearGradient.addColorStop(1, '#c2185b');
            ctx.fillStyle = wearGradient;
            ctx.fillRect(x, padding.top + chartHeight / 2, barWidth, wearHeight);

            if (i % 4 === 0) {
                ctx.fillStyle = '#333';
                ctx.font = '10px Arial';
                ctx.textAlign = 'center';
                ctx.fillText(i.toString(), x + barWidth / 2, this.height - 10);
            }
        }

        ctx.strokeStyle = '#333';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padding.left, padding.top + chartHeight / 2);
        ctx.lineTo(padding.left + chartWidth, padding.top + chartHeight / 2);
        ctx.stroke();

        ctx.fillStyle = '#333';
        ctx.font = '11px Arial';
        ctx.textAlign = 'right';
        ctx.fillText('压力 ↑', padding.left - 5, padding.top + 15);
        ctx.fillText('磨损 ↓', padding.left - 5, this.height - padding.bottom - 5);
        ctx.textAlign = 'center';
        ctx.fillText('齿号', padding.left + chartWidth / 2, this.height - 10);
    }
}

const efficiencyChart = new EfficiencyChart('efficiency-canvas');
const distributionChart = new DistributionChart('distribution-canvas');
