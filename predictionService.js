const sim = require('./simulation');

const LifePredictionModel = {
  PARAMS: {
    CRITICAL_WEAR_DEPTH: 100,
    WARNING_THRESHOLD: 0.7,
    ALERT_THRESHOLD: 0.85,
    MIN_HISTORY_POINTS: 20,
    REGRESSION_WINDOW: 100,
    WEAR_RATE_SMOOTHING: 0.1
  },

  OIL_CONDITION: {
    VISCOSITY_DEGRADATION_RATE: 0.0001,
    MAX_OPERATING_HOURS: 8000,
    WARNING_OPERATING_HOURS: 6000,
    VISCOSITY_WARNING_RATIO: 0.7,
    VISCOSITY_CRITICAL_RATIO: 0.5,
    TEMPERATURE_ACCELERATION_FACTOR: 2.0
  },

  predictRemainingLife(wearHistory, currentWear, operatingParams = {}) {
    if (wearHistory.length < this.PARAMS.MIN_HISTORY_POINTS) {
      return {
        status: 'insufficient_data',
        remainingHours: null,
        remainingCycles: null,
        confidence: 0.3,
        message: '数据不足，需要至少20个历史点'
      };
    }

    const recentHistory = wearHistory.slice(-this.PARAMS.REGRESSION_WINDOW);
    
    const wearRate = this.calculateSmoothedWearRate(recentHistory);
    const wearAcceleration = this.calculateWearAcceleration(recentHistory);
    
    let projectedWearRate = wearRate;
    if (wearAcceleration > 0) {
      projectedWearRate = wearRate * (1 + wearAcceleration * 0.5);
    }

    const remainingWearCapacity = Math.max(0, this.PARAMS.CRITICAL_WEAR_DEPTH - currentWear);
    const remainingHours = projectedWearRate > 0 ? remainingWearCapacity / projectedWearRate : Infinity;
    
    const operatingHours = wearHistory[wearHistory.length - 1].time / 3600;
    const remainingCycles = remainingHours * (operatingParams.rotationSpeed || 1500) * 60;

    const wearRatio = currentWear / this.PARAMS.CRITICAL_WEAR_DEPTH;
    const confidence = this.calculatePredictionConfidence(recentHistory, wearAcceleration);
    
    let status = 'normal';
    let message = '磨损状态正常';
    
    if (wearRatio >= this.PARAMS.ALERT_THRESHOLD) {
      status = 'critical';
      message = '即将达到临界磨损深度，建议立即检修';
    } else if (wearRatio >= this.PARAMS.WARNING_THRESHOLD) {
      status = 'warning';
      message = '磨损深度已达警告阈值，建议安排维护';
    } else if (wearAcceleration > 0.05) {
      status = 'monitor';
      message = '磨损率呈上升趋势，需要密切监控';
    }

    return {
      status,
      message,
      currentWear,
      criticalWear: this.PARAMS.CRITICAL_WEAR_DEPTH,
      wearPercentage: (wearRatio * 100).toFixed(2),
      remainingHours: isFinite(remainingHours) ? remainingHours.toFixed(1) : '> 100000',
      remainingCycles: isFinite(remainingCycles) ? Math.round(remainingCycles) : '> 1e9',
      projectedEndOfLife: this.calculateProjectedDate(remainingHours),
      wearRate: {
        current: wearRate.toExponential(4),
        acceleration: (wearAcceleration * 100).toFixed(2),
        projected: projectedWearRate.toExponential(4)
      },
      confidence: confidence.toFixed(2),
      recommendations: this.generateMaintenanceRecommendations(status, wearAcceleration, remainingHours)
    };
  },

  calculateSmoothedWearRate(history) {
    if (history.length < 2) return 0;
    
    let smoothedRate = 0;
    for (let i = 1; i < history.length; i++) {
      const dt = history[i].time - history[i - 1].time;
      const dw = history[i].totalWear - history[i - 1].totalWear;
      const rate = dt > 0 ? dw / dt : 0;
      smoothedRate = smoothedRate * (1 - this.PARAMS.WEAR_RATE_SMOOTHING) + rate * this.PARAMS.WEAR_RATE_SMOOTHING;
    }
    
    return smoothedRate;
  },

  calculateWearAcceleration(history) {
    if (history.length < 40) return 0;
    
    const midPoint = Math.floor(history.length / 2);
    const firstHalf = history.slice(0, midPoint);
    const secondHalf = history.slice(midPoint);
    
    const rate1 = this.calculateSmoothedWearRate(firstHalf);
    const rate2 = this.calculateSmoothedWearRate(secondHalf);
    
    return rate1 > 0 ? (rate2 - rate1) / rate1 : 0;
  },

  calculatePredictionConfidence(history, acceleration) {
    let confidence = 0.5;
    
    if (history.length >= 100) confidence += 0.2;
    else if (history.length >= 50) confidence += 0.1;
    
    if (Math.abs(acceleration) < 0.02) confidence += 0.2;
    else if (Math.abs(acceleration) < 0.1) confidence += 0.1;
    
    return Math.min(0.95, confidence);
  },

  calculateProjectedDate(remainingHours) {
    if (!isFinite(remainingHours)) return '未定';
    
    const projectedDate = new Date();
    projectedDate.setHours(projectedDate.getHours() + remainingHours);
    return projectedDate.toLocaleDateString('zh-CN');
  },

  generateMaintenanceRecommendations(status, acceleration, remainingHours) {
    const recommendations = [];
    
    switch (status) {
      case 'critical':
        recommendations.push('立即停机检修，更换磨损部件');
        recommendations.push('进行全面的齿轮箱检查');
        recommendations.push('检查润滑油状态和冷却系统');
        break;
      case 'warning':
        recommendations.push('安排计划内维护，在30天内更换部件');
        recommendations.push('增加监测频率至每日一次');
        recommendations.push('准备备件库存');
        break;
      case 'monitor':
        recommendations.push('密切关注磨损趋势变化');
        recommendations.push('检查润滑系统运行状态');
        recommendations.push('确认运行载荷是否在设计范围内');
        break;
      default:
        recommendations.push('保持正常监测频率');
        recommendations.push('按计划进行常规维护');
    }

    if (acceleration > 0.1) {
      recommendations.push('⚠️ 磨损加速明显，建议检查是否存在异常工况');
    }

    if (remainingHours < 1000 && isFinite(remainingHours)) {
      recommendations.push('剩余寿命不足1000小时，请提前安排维护计划');
    }

    return recommendations;
  }
};

const OilChangeReminder = {
  PARAMS: {
    BASE_OPERATING_HOURS: 8000,
    WARNING_HOURS: 6400,
    CRITICAL_HOURS: 7600,
    VISCOSITY_BASELINE: 0.08,
    VISCOSITY_MIN_RATIO: 0.5,
    MAX_CONTAMINATION_LEVEL: 0.15,
    TEMPERATURE_THRESHOLD: 80
  },

  calculateOilCondition(operatingHours, currentViscosity, avgTemperature = 40, contaminationLevel = 0) {
    const baseHours = this.PARAMS.BASE_OPERATING_HOURS;
    
    const tempFactor = avgTemperature > 60 ? 
      1 + (avgTemperature - 60) * 0.02 : 1;
    const adjustedMaxHours = baseHours / tempFactor;
    
    const viscosityRatio = currentViscosity / this.PARAMS.VISCOSITY_BASELINE;
    
    const hoursRatio = operatingHours / adjustedMaxHours;
    const healthScore = Math.max(0, 1 - Math.max(hoursRatio, (1 - viscosityRatio) * 2, contaminationLevel));
    
    const remainingHours = Math.max(0, adjustedMaxHours - operatingHours);
    
    let status = 'normal';
    let message = '润滑油状态良好';
    
    if (viscosityRatio < this.PARAMS.VISCOSITY_MIN_RATIO) {
      status = 'critical';
      message = '粘度严重下降，必须立即换油';
    } else if (contaminationLevel > this.PARAMS.MAX_CONTAMINATION_LEVEL) {
      status = 'critical';
      message = '污染度过高，必须立即换油';
    } else if (operatingHours >= this.PARAMS.CRITICAL_HOURS) {
      status = 'critical';
      message = '已达到临界运行时长，立即换油';
    } else if (operatingHours >= this.PARAMS.WARNING_HOURS) {
      status = 'warning';
      message = '即将达到换油周期，建议近期换油';
    } else if (healthScore < 0.4) {
      status = 'warning';
      message = '油液健康度较低，建议监测';
    }

    return {
      status,
      message,
      healthScore: (healthScore * 100).toFixed(1),
      operatingHours,
      maxOperatingHours: adjustedMaxHours.toFixed(0),
      remainingHours: remainingHours.toFixed(0),
      percentageUsed: ((operatingHours / adjustedMaxHours) * 100).toFixed(1),
      viscosity: {
        current: currentViscosity.toFixed(4),
        baseline: this.PARAMS.VISCOSITY_BASELINE,
        ratio: viscosityRatio.toFixed(2),
        degradation: ((1 - viscosityRatio) * 100).toFixed(1)
      },
      temperature: {
        average: avgTemperature,
        adjustmentFactor: tempFactor.toFixed(2)
      },
      contamination: {
        level: (contaminationLevel * 100).toFixed(1),
        threshold: (this.PARAMS.MAX_CONTAMINATION_LEVEL * 100).toFixed(1)
      },
      nextOilChange: {
        recommendedHours: remainingHours.toFixed(0),
        recommendedDate: this.calculateNextOilChangeDate(remainingHours),
        urgency: this.getUrgencyLevel(status)
      },
      recommendations: this.generateOilRecommendations(status, healthScore, viscosityRatio)
    };
  },

  calculateNextOilChangeDate(remainingHours) {
    const projectedDate = new Date();
    projectedDate.setHours(projectedDate.getHours() + Number(remainingHours));
    return projectedDate.toLocaleDateString('zh-CN');
  },

  getUrgencyLevel(status) {
    switch (status) {
      case 'critical': return '紧急';
      case 'warning': return '建议';
      default: return '正常';
    }
  },

  generateOilRecommendations(status, healthScore, viscosityRatio) {
    const recommendations = [];
    
    switch (status) {
      case 'critical':
        recommendations.push('立即更换润滑油');
        recommendations.push('彻底冲洗齿轮箱');
        recommendations.push('更换滤清器');
        recommendations.push('检查密封件是否泄漏');
        break;
      case 'warning':
        recommendations.push('计划在2周内更换润滑油');
        recommendations.push('增加油液监测频率');
        recommendations.push('检查冷却系统运行状态');
        break;
      default:
        recommendations.push('按正常周期监测油液状态');
        recommendations.push('每次换油时记录基线粘度');
    }

    if (viscosityRatio < 0.7) {
      recommendations.push('⚠️ 粘度降解较快，建议检查是否存在过热或氧化问题');
    }

    recommendations.push('每次换油后进行油液分析，建立基准数据');
    
    return recommendations;
  },

  estimateViscosityDegradation(initialViscosity, operatingHours, avgTemperature = 40) {
    const tempFactor = Math.exp((avgTemperature - 40) / 20 * Math.log(2));
    const degradationRate = this.PARAMS.VISCOSITY_BASELINE * 0.00001 * tempFactor;
    const degraded = initialViscosity - degradationRate * operatingHours;
    return Math.max(degraded, this.PARAMS.VISCOSITY_BASELINE * 0.3);
  }
};

const AnomalyDetection = {
  THRESHOLDS: {
    WEAR_RATE_SPIKE: 5,
    EFFICIENCY_DROP: 0.05,
    LAMBDA_DROP: 0.3,
    TEMPERATURE_SPIKE: 15
  },

  detectWearAnomalies(currentWearRate, baselineWearRate) {
    const anomalies = [];
    const ratio = baselineWearRate > 0 ? currentWearRate / baselineWearRate : 1;
    
    if (ratio > this.THRESHOLDS.WEAR_RATE_SPIKE) {
      anomalies.push({
        type: 'wear_rate_spike',
        severity: 'critical',
        message: `磨损率突增 ${ratio.toFixed(1)} 倍`,
        value: ratio
      });
    }
    
    return anomalies;
  },

  detectEfficiencyAnomalies(currentEfficiency, baselineEfficiency) {
    const anomalies = [];
    const drop = baselineEfficiency - currentEfficiency;
    
    if (drop > this.THRESHOLDS.EFFICIENCY_DROP) {
      anomalies.push({
        type: 'efficiency_drop',
        severity: 'warning',
        message: `效率下降 ${(drop * 100).toFixed(1)}%`,
        value: drop
      });
    }
    
    return anomalies;
  },

  detectLubricationAnomalies(currentLambda, baselineLambda) {
    const anomalies = [];
    const drop = baselineLambda - currentLambda;
    
    if (drop > this.THRESHOLDS.LAMBDA_DROP && currentLambda < 1.5) {
      anomalies.push({
        type: 'lubrication_degradation',
        severity: 'warning',
        message: `润滑状态恶化，λ下降 ${drop.toFixed(2)}`,
        value: drop
      });
    }
    
    return anomalies;
  },

  generateAlert(anomalies) {
    if (anomalies.length === 0) return null;
    
    const criticalCount = anomalies.filter(a => a.severity === 'critical').length;
    const warningCount = anomalies.filter(a => a.severity === 'warning').length;
    
    return {
      timestamp: new Date().toISOString(),
      level: criticalCount > 0 ? 'critical' : 'warning',
      totalAnomalies: anomalies.length,
      criticalCount,
      warningCount,
      details: anomalies,
      summary: `检测到 ${anomalies.length} 个异常: ${criticalCount} 个严重, ${warningCount} 个警告`
    };
  }
};

module.exports = {
  LifePredictionModel,
  OilChangeReminder,
  AnomalyDetection
};
