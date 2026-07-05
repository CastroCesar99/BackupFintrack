import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      }
    ],
  },
  allowedDevOrigins: [
    "6000-firebase-studio-1747249310377.cluster-uf6urqn4lned4spwk4xorq6bpo.cloudworkstations.dev",
    "*.cloudworkstations.dev"
  ]
};

export default nextConfig;