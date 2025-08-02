FROM node:20-alpine

WORKDIR /app

# Install Python for terminal client
RUN apk add --no-cache python3 py3-pip

# Copy package files
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm ci --only=production

# Install Python dependencies for terminal client
RUN pip3 install --break-system-packages aiohttp

# Copy source code
COPY . .

# Make Python script executable
RUN chmod +x terminal_client.py

# Create data directory
RUN mkdir -p /data

# Expose the data volume
VOLUME ["/data", "/claude-projects"]

# Set environment variables
ENV NODE_ENV=production

# Run the CLI
ENTRYPOINT ["npm", "run", "cli"]
CMD ["start"]