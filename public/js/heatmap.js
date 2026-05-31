class WearHeatmap {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');
        this.width = this.canvas.width;
        this.height = this.canvas.height;
        this.data = [];
        this.maxWear = 1;
    }

    updateData(heatmapData, stats) {
        this.data = heatmapData;
        this.maxWear = Math.max(stats.maxWear, 1e-9);
        this.stats = stats;
        this.draw();
    }

    getWearColor(normalizedValue) {
        const value = Math.min(Math.max(normalizedValue, 0), 1);
        
        const r = Math.floor(255 * value);
        const g = Math.floor(255 * (1 - value * 0.8));
        const b = Math.floor(255 * (1 - value));
        
        return `rgb(${r}, ${g}, ${b})`;
    }

    draw() {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.width, this.height);

        if (this.data.length === 0) return;

        const numTeeth = this.data.length;
        const toothWidth = (this.width - 60) / numTeeth;
        const toothHeight = this.height - 40;
        const startX = 50;
        const startY = 10;

        for (let i = 0; i < numTeeth; i++) {
            const tooth = this.data[i];
            const normalizedWear = tooth.wearDepth / this.maxWear;
            const color = this.getWearColor(normalizedWear);

            const x = startX + i * toothWidth;
            const y = startY;
            const w = toothWidth - 2;
            const h = toothHeight * (0.2 + normalizedWear * 0.8);

            ctx.fillStyle = color;
            ctx.fillRect(x, y + toothHeight - h, w, h);

            ctx.strokeStyle = '#333';
            ctx.lineWidth = 0.5;
            ctx.strokeRect(x, y + toothHeight - h, w, h);

            if (i % 4 === 0) {
                ctx.fillStyle = '#333';
                ctx.font = '10px Arial';
                ctx.textAlign = 'center';
                ctx.fillText(i.toString(), x + w / 2, this.height - 5);
            }
        }

        ctx.fillStyle = '#333';
        ctx.font = '12px Arial';
        ctx.textAlign = 'right';
        ctx.fillText('齿号', this.width - 5, this.height - 5);

        ctx.save();
        ctx.translate(15, this.height / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.textAlign = 'center';
        ctx.fillText('磨损深度', 0, 0);
        ctx.restore();
    }
}

const wearHeatmap = new WearHeatmap('heatmap-canvas');
