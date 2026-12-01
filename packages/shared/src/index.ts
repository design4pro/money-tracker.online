/** Contract shared by the API, web and mobile apps. */
export interface HealthResponse {
  status: 'ok';
  service: string;
}
