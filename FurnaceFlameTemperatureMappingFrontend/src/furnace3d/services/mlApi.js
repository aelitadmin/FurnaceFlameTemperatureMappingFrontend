// src/furnace3d/services/mlApi.js
/**
 * ML Backend API Client
 * Handles communication with the ML anomaly detection backend
 */

import axios from 'axios';
import { getCsrfToken } from '../../api.js';

// ML Backend URL - configure based on deployment
const ML_BASE_URL = import.meta.env.VITE_ML_API_URL || '/ml-api/';

const mlApi = axios.create({
  baseURL: ML_BASE_URL,
  timeout: 30000, // 30 second timeout for ML operations
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

function toAbhiFtmData(runData = {}) {
  const data = Object.fromEntries(
    Object.entries(runData).filter(([, value]) => typeof value === 'number' && Number.isFinite(value))
  );
  const boiler = runData.boiler_params || {};
  const coal = runData.coal_mill_params || {};
  const average = (values) => {
    const numbers = Array.isArray(values) ? values.filter(Number.isFinite) : [];
    return numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : undefined;
  };

  const pressure = Number(boiler.steam_pressure);
  const steamFlow = Number(boiler.steam_flow);
  const oxygen = Number(boiler.o2_level);
  const coalFlow = average(coal.coal_flows);
  const paFlow = average(coal.pa_flows);
  if (Number.isFinite(pressure)) {
    data.main_steam_pressure_l = pressure;
    data.main_steam_pressure_r = pressure;
  }
  if (Number.isFinite(steamFlow)) {
    data.main_steam_flow_l = steamFlow / 2;
    data.main_steam_flow_r = steamFlow / 2;
  }
  if (Number.isFinite(oxygen)) {
    data.o2_aph_inlet_pcr_l = oxygen;
    data.o2_aph_inlet_pcr_r = oxygen;
  }
  if (coalFlow !== undefined) data.coal_flow = coalFlow;
  if (paFlow !== undefined) data.total_pa_flow = paFlow;
  return data;
}

function normalizePrediction(prediction = {}) {
  const risk = String(prediction.risk_level || '').toUpperCase();
  const riskConfidence = { CRITICAL: 0.95, HIGH: 0.85, MEDIUM: 0.65, LOW: 0.2 }[risk];
  const isAnomaly = prediction.is_anomaly ?? ['CRITICAL', 'HIGH', 'MEDIUM'].includes(risk);
  return {
    ...prediction,
    is_anomaly: isAnomaly,
    anomaly_score: Number(prediction.anomaly_score ?? 0),
    confidence_score: Number(prediction.confidence_score ?? prediction.confidence ?? 0),
    anomaly_confidence: Number(prediction.anomaly_confidence ?? riskConfidence ?? 0),
    contributing_parameters: prediction.contributing_parameters ||
      (prediction.high_risk_features || []).map((feature) => ({
        parameter: feature.feature,
        contribution: feature.z_score,
      })),
    timestamp: prediction.timestamp || new Date().toISOString(),
  };
}

// Request interceptor for logging
mlApi.interceptors.request.use(
  async (config) => {
    const method = (config.method || 'get').toLowerCase();
    if (!['get', 'head', 'options'].includes(method)) {
      config.headers = config.headers || {};
      config.headers['X-CSRF-Token'] = await getCsrfToken();
    }
    console.log('ML API Request: ' + config.method?.toUpperCase() + ' ' + config.url);
    return config;
  },
  (error) => {
    console.error('ML API Request Error:', error);
    return Promise.reject(error);
  }
);

// Response interceptor for error handling
mlApi.interceptors.response.use(
  (response) => {
    return response;
  },
  (error) => {
    console.error('ML API Response Error:', error);
    
    if (error.response) {
      // Server responded with error status
      const { status, data } = error.response;
      
      switch (status) {
        case 401:
          console.error('ML API: Unauthorized access');
          break;
        case 404:
          console.error('ML API: Resource not found');
          break;
        case 503:
          console.error('ML API: Service unavailable - model not loaded');
          break;
        default:
          console.error(`ML API: Server error ${status}`);
      }
      
      return Promise.reject({
        status,
        message: data?.message || data?.detail || 'ML API error',
        isMLError: true,
      });
    } else if (error.request) {
      // Request made but no response received
      console.error('ML API: No response received - server may be down');
      return Promise.reject({
        status: 0,
        message: 'ML backend server is not responding',
        isMLError: true,
      });
    } else {
      // Error in request configuration
      console.error('ML API: Request configuration error', error.message);
      return Promise.reject({
        status: -1,
        message: error.message,
        isMLError: true,
      });
    }
  }
);

/**
 * ML API Service
 */
export const mlApiService = {
  /**
   * Check ML backend health
   */
  async checkHealth() {
    try {
      const response = await mlApi.get('');
      return response.data;
    } catch (error) {
      console.error('Health check failed:', error);
      throw error;
    }
  },

  /**
   * Get model information
   */
  async getModelInfo() {
    try {
      const response = await mlApi.get('api/feature_importance');
      const importance = response.data?.feature_importance || {};
      return {
        model_loaded: true,
        feature_count: Object.keys(importance).length,
        contamination: null,
        feature_importance: Array.isArray(importance)
          ? importance
          : Object.entries(importance).map(([feature, score]) => ({ feature, importance: score })),
      };
    } catch (error) {
      console.error('Get model info failed:', error);
      throw error;
    }
  },

  /**
   * Train the anomaly detection model
   */
  async trainModel(contamination = 0.1) {
    try {
      void contamination; // AbhiFTMAI retrains with its configured model settings.
      const response = await mlApi.post('api/retrain');
      return response.data;
    } catch (error) {
      console.error('Model training failed:', error);
      throw error;
    }
  },

  /**
   * Load a pre-trained model
   */
  async loadModel(modelPath = 'models/anomaly_detector.pkl') {
    void modelPath; // AbhiFTMAI loads its persisted model during application startup.
    return this.getModelInfo();
  },

  /**
   * Predict anomaly for a single run
   */
  async predictAnomaly(runData, options = {}) {
    try {
      void options;
      const response = await mlApi.post('api/predict', { data: toAbhiFtmData(runData) });
      return normalizePrediction(response.data);
    } catch (error) {
      console.error('Anomaly prediction failed:', error);
      throw error;
    }
  },

  /**
   * Predict anomalies for multiple runs (batch)
   */
  async predictAnomaliesBatch(runsData, options = {}) {
    try {
      void options;
      const response = await mlApi.post('api/batch_predict', {
        data_points: runsData.map(toAbhiFtmData),
      });
      return {
        ...response.data,
        predictions: (response.data?.predictions || []).map(normalizePrediction),
      };
    } catch (error) {
      console.error('Batch anomaly prediction failed:', error);
      throw error;
    }
  },

  /**
   * Analyze historical patterns
   */
  async analyzeHistoricalPatterns() {
    try {
      const response = await mlApi.get('api/statistics');
      return response.data;
    } catch (error) {
      console.error('Historical analysis failed:', error);
      throw error;
    }
  },

  /**
   * Convert furnace model to ML API format
   */
  convertFurnaceModelToMLFormat(model) {
    if (!model || !model.layers) {
      throw new Error('Invalid furnace model');
    }

    // Extract temperature profile
    const temperatures = model.layers.map(layer => layer.temperature?.avg || 1200);
    const tempProfile = {
      temperatures,
      mean: temperatures.reduce((a, b) => a + b, 0) / temperatures.length,
      std: Math.sqrt(temperatures.reduce((sum, temp) => sum + Math.pow(temp - (temperatures.reduce((a, b) => a + b, 0) / temperatures.length), 2), 0) / temperatures.length),
      range: Math.max(...temperatures) - Math.min(...temperatures),
    };

    // Extract corner temperatures for uniformity analysis
    const cornerTemps = [];
    model.layers.forEach(layer => {
      layer.burners.forEach(burner => {
        if (burner.temperature) {
          cornerTemps.push(burner.temperature);
        }
      });
    });

    // Extract burner tilts
    const burnerTilts = model.layers.map(layer => layer.tiltDeg || 0);

    // Extract coal mill data
    const coalFlows = [];
    const paFlows = [];
    model.layers.forEach(layer => {
      layer.burners.forEach(burner => {
        if (burner.mill) {
          if (burner.mill.coalFlowTph) coalFlows.push(burner.mill.coalFlowTph);
          if (burner.mill.paFlowTph) paFlows.push(burner.mill.paFlowTph);
        }
      });
    });

    // Construct ML API format
    return {
      temperature_profile: tempProfile,
      corner_temperatures: cornerTemps,
      boiler_params: {
        steam_pressure: 100, // Default - would come from actual data
        steam_flow: 50,      // Default - would come from actual data
        o2_level: 4.0,       // Default - would come from actual data
      },
      coal_mill_params: {
        coal_flows: coalFlows.length > 0 ? coalFlows : [10, 11, 12, 10],
        pa_flows: paFlows.length > 0 ? paFlows : [20, 19, 21, 18],
      },
      burner_tilts: burnerTilts,
      corner_temp_std: Math.sqrt(cornerTemps.reduce((sum, temp) => sum + Math.pow(temp - (cornerTemps.reduce((a, b) => a + b, 0) / cornerTemps.length), 2), 0) / cornerTemps.length),
      corner_temp_range: cornerTemps.length > 0 ? Math.max(...cornerTemps) - Math.min(...cornerTemps) : 0,
      burner_tilt_mean: burnerTilts.reduce((a, b) => a + b, 0) / burnerTilts.length,
    };
  },

  /**
   * Convert ML prediction result to frontend format
   */
  convertMLPredictionToFrontendFormat(mlPrediction) {
    return {
      is_anomaly: mlPrediction.is_anomaly,
      anomaly_score: mlPrediction.anomaly_score,
      confidence_score: mlPrediction.confidence_score,
      anomaly_confidence: mlPrediction.anomaly_confidence,
      contributing_parameters: mlPrediction.contributing_parameters,
      timestamp: mlPrediction.timestamp,
      
      // Additional fields for compatibility with existing frontend
      risk_level: mlPrediction.is_anomaly ? 'HIGH' : 'LOW',
      probability: mlPrediction.anomaly_confidence,
      failure_mode: mlPrediction.is_anomaly ? 'Anomalous operation detected' : 'Normal operation',
      estimated_time_to_failure: mlPrediction.is_anomaly ? 'Review required' : 'N/A',
      recommended_actions: mlPrediction.is_anomaly ? [
        'Review operational parameters',
        'Check temperature uniformity',
        'Verify combustion efficiency',
        'Inspect equipment if needed'
      ] : ['Continue normal monitoring'],
    };
  },
};

export default mlApi;
